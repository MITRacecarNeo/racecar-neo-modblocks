import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow-semi-condensed/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./style.css";

import * as Blockly from "blockly/core";
import * as En from "blockly/msg/en";

import { LIBRARY } from "../generator/definitions";
import { generate, ProgramError } from "../generator/generate";
import { Program } from "../generator/types";
import { validate } from "../generator/validate";
import { Conversion, describe, readPython } from "../reader/read";
import { PythonError } from "../reader/syntax";
import { defineBlocks, definitionId } from "./blocks";
import { blockAt, emptyProgram, loadProgram, MARGIN, readWorkspace, Snapshot } from "./convert";
import { DEFINITIONS } from "./definitions";
import { picture } from "./picture";
import { addCategoryStyles, currentTheme } from "./theme";
import { MAX_INSTANCES, toolbox } from "./toolbox";

const LOOSE = "Connect this block to a stack.";
const NAME_LENGTH = 30;

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const nameInput = element<HTMLInputElement>("name");
const fileInput = element<HTMLInputElement>("file");
const exportButton = element<HTMLButtonElement>("export");
const pictureButton = element<HTMLButtonElement>("picture");
const pythonView = element("python");
const statusLine = element("status");
const problemList = element("problems");
const keptSection = element("kept");
const keptList = element("kept-code");
const adviceList = element("advice");

Blockly.setLocale(En as unknown as Record<string, string>);
defineBlocks();
addCategoryStyles();

const workspace = Blockly.inject("workspace", {
  toolbox: toolbox(),
  theme: currentTheme(),
  renderer: "zelos",
  maxInstances: MAX_INSTANCES,
  trashcan: true,
  zoom: { controls: true, startScale: 0.8 },
  move: { scrollbars: true, drag: true, wheel: true },
});

let library = LIBRARY;
let snapshot: Snapshot;
let python = "";
/** Code without a block in the Python file that was opened, with the block that holds it. */
let kept: { text: string; blockId: string | undefined }[] = [];

function setStatus(state: "ready" | "error", text: string): void {
  statusLine.dataset.state = state;
  statusLine.textContent = `${state === "ready" ? "\u2713" : "\u2715"} ${text}`;
}

/** The words of a block before its first input, or the start of its text. */
function blockName(blockId: string | undefined): string {
  const block = blockId ? workspace.getBlockById(blockId) : null;
  const label = block ? (DEFINITIONS.blocks.get(definitionId(block.type))?.label ?? "") : "";
  return (label.split(/[{:]/)[0] as string).trim() || block?.toString(NAME_LENGTH) || "value";
}

/** A list entry that goes to a block. */
function blockLink(text: string, blockId: string | undefined): HTMLLIElement {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", () => {
    const block = blockId ? workspace.getBlockById(blockId) : null;
    if (!block) return;
    workspace.centerOnBlock(block.id);
    Blockly.getFocusManager().focusNode(block);
  });
  item.append(button);
  return item;
}

function refresh(): void {
  snapshot = readWorkspace(workspace, library);
  const problems = validate(snapshot.program, DEFINITIONS);
  for (const block of snapshot.loose) {
    problems.push({ path: block.id, code: "loose_block", message: LOOSE });
    snapshot.blocks.set(block.id, block.id);
  }

  const warnings = new Map<string, string[]>();
  problemList.replaceChildren(
    ...problems.map((problem) => {
      const id = blockAt(problem.path, snapshot.blocks);
      if (id) warnings.set(id, [...(warnings.get(id) ?? []), problem.message]);
      return blockLink(`${blockName(id)}: ${problem.message}`, id);
    })
  );
  // Warning icons are not edits, so they stay out of the undo history.
  Blockly.Events.disable();
  for (const block of workspace.getAllBlocks(false)) block.setWarningText(warnings.get(block.id)?.join("\n") ?? null);
  Blockly.Events.enable();

  const left = kept.filter(({ blockId }) => blockId && workspace.getBlockById(blockId));
  keptList.replaceChildren(...left.map(({ text, blockId }) => blockLink(text, blockId)));
  keptSection.hidden = left.length === 0 && adviceList.childElementCount === 0;

  try {
    python = generate(snapshot.program, DEFINITIONS, { allowEmpty: true });
  } catch (error) {
    if (!(error instanceof ProgramError)) throw error;
    python = "";
  }
  pythonView.textContent = python;
  exportButton.disabled = problems.length > 0;
  if (problems.length === 0) setStatus("ready", "Ready");
  else setStatus("error", `${problems.length} ${problems.length === 1 ? "problem" : "problems"}`);
}

function show(program: Program, conversion?: Conversion): void {
  kept = [];
  adviceList.replaceChildren();
  library = program.library;
  loadProgram(program, workspace);
  workspace.clearUndo();
  const { left, top } = workspace.getBlocksBoundingBox();
  workspace.scroll((MARGIN - left) * workspace.scale, (MARGIN - top) * workspace.scale);
  refresh();
  if (!conversion) return;
  kept = conversion.kept.map((code) => ({ text: describe(code), blockId: blockAt(code.path, snapshot.blocks) }));
  adviceList.replaceChildren(
    ...conversion.advice.map(({ path, message }) => {
      const item = document.createElement("li");
      item.textContent = `${path}: ${message}`;
      return item;
    })
  );
  refresh();
}

function download(name: string, content: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function fileName(): string {
  return nameInput.value.trim().replace(/[^A-Za-z0-9_-]+/g, "_") || "program";
}

async function openPython(file: File): Promise<void> {
  let conversion: Conversion;
  try {
    conversion = readPython(await file.text(), DEFINITIONS, LIBRARY);
  } catch (error) {
    if (!(error instanceof PythonError)) throw error;
    const [problem] = error.problems;
    setStatus("error", `${file.name}, ${problem?.path}: ${problem?.message}`);
    return;
  }
  nameInput.value = file.name.replace(/\.py$/i, "");
  show(conversion.program, conversion);
}

async function open(file: File): Promise<void> {
  if (/\.py$/i.test(file.name)) return openPython(file);
  let program: unknown;
  try {
    program = JSON.parse(await file.text());
  } catch {
    setStatus("error", `${file.name}: This is not a RACECAR Neo block program.`);
    return;
  }
  const [problem] = validate(program, DEFINITIONS, { allowEmpty: true });
  if (problem) {
    setStatus("error", `${file.name}: ${problem.message}`);
    return;
  }
  nameInput.value = file.name.replace(/(\.blocks)?\.json$/, "");
  show(program as Program);
}

function newProgram(): Program {
  return { ...emptyProgram(), layout: { start: { x: MARGIN, y: MARGIN }, update: { x: MARGIN, y: 260 } } };
}

function hasWork(): boolean {
  return workspace.getAllBlocks(false).length > 2;
}

element("new").addEventListener("click", () => {
  if (hasWork() && !confirm("Clear all blocks?")) return;
  nameInput.value = "program";
  show(newProgram());
});
element("open").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void open(file);
});
element("save").addEventListener("click", () => {
  const text = `${JSON.stringify(snapshot.program, null, 2)}\n`;
  download(`${fileName()}.blocks.json`, new Blob([text], { type: "application/json" }));
});
exportButton.addEventListener("click", () => {
  download(`${fileName()}.py`, new Blob([python], { type: "text/x-python" }));
});
pictureButton.addEventListener("click", async () => {
  const name = fileName();
  pictureButton.disabled = true;
  try {
    download(`${name}.png`, await picture(workspace));
  } catch (error) {
    console.error(error);
    setStatus("error", "The picture was not saved. Try again.");
  } finally {
    pictureButton.disabled = false;
  }
});

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => workspace.setTheme(currentTheme()));
workspace.addChangeListener((event) => {
  if (!event.isUiEvent && !workspace.isDragging()) refresh();
});

show(newProgram());
