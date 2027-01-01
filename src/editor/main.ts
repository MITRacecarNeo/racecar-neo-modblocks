import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow-semi-condensed/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./style.css";

import { createEditor, EditorState } from "./editor";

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

const editor = createEditor(element("workspace"), { onChange: update });

function setStatus(state: "ready" | "error", text: string): void {
  statusLine.dataset.state = state;
  statusLine.textContent = `${state === "ready" ? "\u2713" : "\u2715"} ${text}`;
}

/** A list entry that goes to a block. */
function blockLink(text: string, blockId: string | undefined): HTMLLIElement {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", () => editor.showBlock(blockId));
  item.append(button);
  return item;
}

function update({ python, preview, problems, kept, advice }: EditorState): void {
  problemList.replaceChildren(
    ...problems.map(({ blockName, message, blockId }) => blockLink(`${blockName}: ${message}`, blockId))
  );
  keptList.replaceChildren(...kept.map(({ text, blockId }) => blockLink(text, blockId)));
  adviceList.replaceChildren(
    ...advice.map(({ path, message }) => {
      const item = document.createElement("li");
      item.textContent = `${path}: ${message}`;
      return item;
    })
  );
  keptSection.hidden = kept.length === 0 && advice.length === 0;
  pythonView.textContent = preview;
  exportButton.disabled = python === null;
  if (problems.length === 0) setStatus("ready", "Ready");
  else setStatus("error", `${problems.length} ${problems.length === 1 ? "problem" : "problems"}`);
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

async function open(file: File): Promise<void> {
  const text = await file.text();
  const isPython = /\.py$/i.test(file.name);
  let program: unknown;
  if (!isPython) {
    try {
      program = JSON.parse(text);
    } catch {
      setStatus("error", `${file.name}: This is not a RACECAR Neo block program.`);
      return;
    }
  }
  const [problem] = isPython ? editor.loadPython(text) : editor.load(program);
  if (problem) {
    setStatus("error", `${file.name}${isPython ? `, ${problem.path}` : ""}: ${problem.message}`);
    return;
  }
  nameInput.value = file.name.replace(/\.py$/i, "").replace(/(\.blocks)?\.json$/, "");
  update(editor.getState());
}

element("new").addEventListener("click", () => {
  if (editor.hasBlocks() && !confirm("Clear all blocks?")) return;
  nameInput.value = "program";
  editor.clear();
  update(editor.getState());
});
element("open").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void open(file);
});
element("save").addEventListener("click", () => {
  const text = `${JSON.stringify(editor.getState().program, null, 2)}\n`;
  download(`${fileName()}.blocks.json`, new Blob([text], { type: "application/json" }));
});
exportButton.addEventListener("click", () => {
  const { python } = editor.getState();
  if (python !== null) download(`${fileName()}.py`, new Blob([python], { type: "text/x-python" }));
});
pictureButton.addEventListener("click", async () => {
  const name = fileName();
  pictureButton.disabled = true;
  try {
    download(`${name}.png`, await editor.picture());
  } catch (error) {
    console.error(error);
    setStatus("error", "The picture was not saved. Try again.");
  } finally {
    pictureButton.disabled = false;
  }
});

update(editor.getState());
