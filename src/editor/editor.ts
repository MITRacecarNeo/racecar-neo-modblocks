/** A block editor inside an element of a page. */

import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-600.css";
import "./blocks.css";

import * as Blockly from "blockly/core";
import * as En from "blockly/msg/en";

import { LIBRARY } from "../generator/definitions";
import { generateLines, ProgramError } from "../generator/generate";
import { Problem, Program } from "../generator/types";
import { validate } from "../generator/validate";
import { describe } from "../reader/read";
import { defineBlocks, definitionId } from "./blocks";
import { blockAt, emptyProgram, loadProgram, MARGIN, readWorkspace, Snapshot } from "./convert";
import { toBlocks } from "./converter";
import { DEFINITIONS } from "./definitions";
import { keepFocus } from "./focus";
import { picture } from "./picture";
import { addCategoryStyles, applyTheme, ThemeSetting } from "./theme";
import { MAX_INSTANCES, toolbox } from "./toolbox";

const LOOSE = "Connect this block to a stack.";
const NAME_LENGTH = 30;

export interface EditorProblem extends Problem {
  /** For showBlock. */
  blockId: string | undefined;
  /** The first words of the block. */
  blockName: string;
}

export interface EditorState {
  /** The saved program. It leaves out blocks that are not connected to a stack. */
  program: Program;
  /** null while there are problems. */
  python: string | null;
  /** The Python for display. Empty slots are _____. */
  preview: string;
  problems: EditorProblem[];
  /** Code without a block in the Python that was opened, while its block is still there. */
  kept: { text: string; blockId: string | undefined }[];
  /** Advice about the Python that was opened. */
  advice: Problem[];
}

export interface EditorOptions {
  /** Shows a program without a toolbox and without changes. */
  readOnly?: boolean;
  theme?: ThemeSetting;
  /** Runs after each change by a person, not after load, loadPython, or clear. */
  onChange?: (state: EditorState) => void;
}

Blockly.setLocale(En as unknown as Record<string, string>);
defineBlocks();
addCategoryStyles();
keepFocus();

function newProgram(): Program {
  return { ...emptyProgram(), layout: { start: { x: MARGIN, y: MARGIN }, update: { x: MARGIN, y: 260 } } };
}

export class Editor {
  private readonly workspace: Blockly.WorkspaceSvg;
  private readonly resize: ResizeObserver;
  private readonly darkMode = matchMedia("(prefers-color-scheme: dark)");
  private theme: ThemeSetting;
  private library = LIBRARY;
  private snapshot!: Snapshot;
  private state!: EditorState;
  private lines: (string | undefined)[] = [];
  private kept: EditorState["kept"] = [];
  private advice: Problem[] = [];
  private last = "";

  constructor(private readonly element: HTMLElement, private readonly options: EditorOptions = {}) {
    this.theme = options.theme ?? "auto";
    element.classList.add("modblocks");
    this.workspace = Blockly.inject(element, {
      ...(options.readOnly ? { readOnly: true } : { toolbox: toolbox(), maxInstances: MAX_INSTANCES, trashcan: true }),
      // Blockly takes its icons and sounds from its website unless it gets a folder.
      media: new URL(/* @vite-ignore */ MEDIA, import.meta.url).href,
      theme: applyTheme(element, this.theme),
      renderer: "zelos",
      zoom: { controls: true, startScale: 0.8 },
      move: { scrollbars: true, drag: true, wheel: true },
    });
    this.darkMode.addEventListener("change", this.updateTheme);
    this.resize = new ResizeObserver(() => Blockly.svgResize(this.workspace));
    this.resize.observe(element);
    this.workspace.addChangeListener((event) => {
      if (!event.isUiEvent && !this.workspace.isDragging()) this.changed();
    });
    this.show(newProgram());
  }

  /** Opens a saved program. Gives the problems of a file that cannot open, and then changes nothing. */
  load(program: unknown): Problem[] {
    const problems = validate(program, DEFINITIONS, { allowEmpty: true });
    if (problems.length === 0) this.show(program as Program);
    return problems;
  }

  /** Opens Python. Gives the problems of a file that cannot open, and then changes nothing. */
  loadPython(python: string): Problem[] {
    const { program, problems, kept, advice } = toBlocks(python);
    if (!program) return problems;
    this.show(program);
    this.kept = kept.map((code) => ({ text: describe(code), blockId: blockAt(code.path, this.snapshot.blocks) }));
    this.advice = advice;
    this.refresh();
    return [];
  }

  /** Opens an empty program. */
  clear(): void {
    this.show(newProgram());
  }

  /** True when there are blocks besides on start and on update. */
  hasBlocks(): boolean {
    return this.workspace.getAllBlocks(false).length > 2;
  }

  getState(): EditorState {
    this.refresh();
    return this.state;
  }

  /** Moves to a block and selects it. */
  showBlock(blockId: string | undefined): boolean {
    const block = blockId ? this.workspace.getBlockById(blockId) : null;
    if (!block) return false;
    this.workspace.centerOnBlock(block.id, true);
    Blockly.getFocusManager().focusNode(block);
    // Centering puts the start of a wide block behind the categories. Focus corrects this only when it changes.
    this.workspace.scrollBoundsIntoView(block.getBoundingRectangleWithoutChildren());
    return true;
  }

  /** The block that wrote a line of the Python, counted from 1. */
  blockAtLine(line: number): string | undefined {
    this.refresh();
    return this.lines[line - 1];
  }

  undo(): void {
    this.workspace.undo(false);
  }

  redo(): void {
    this.workspace.undo(true);
  }

  setTheme(theme: ThemeSetting): void {
    this.theme = theme;
    this.updateTheme();
  }

  /** A PNG of every block. */
  picture(): Promise<Blob> {
    return picture(this.workspace);
  }

  /** Removes the editor from the page. */
  dispose(): void {
    this.darkMode.removeEventListener("change", this.updateTheme);
    this.resize.disconnect();
    this.workspace.dispose();
    this.element.classList.remove("modblocks");
  }

  private readonly updateTheme = (): void => {
    this.workspace.setTheme(applyTheme(this.element, this.theme));
  };

  private show(program: Program): void {
    this.kept = [];
    this.advice = [];
    this.library = program.library;
    loadProgram(program, this.workspace);
    this.workspace.clearUndo();
    const { left, top } = this.workspace.getBlocksBoundingBox();
    this.workspace.scroll((MARGIN - left) * this.workspace.scale, (MARGIN - top) * this.workspace.scale);
    this.refresh();
    this.last = this.content();
  }

  /** Blockly reports the blocks of a program it loaded too, in a later frame. */
  private changed(): void {
    this.refresh();
    const content = this.content();
    if (content === this.last) return;
    this.last = content;
    this.options.onChange?.(this.state);
  }

  private content(): string {
    return JSON.stringify([this.state.program, this.state.problems]);
  }

  private refresh(): void {
    this.snapshot = readWorkspace(this.workspace, this.library);
    const { program, blocks, loose, owners } = this.snapshot;
    const found = validate(program, DEFINITIONS);
    for (const block of loose) {
      found.push({ path: block.id, code: "loose_block", message: LOOSE });
      blocks.set(block.id, block.id);
    }
    const problems = found.map((problem) => {
      const blockId = blockAt(problem.path, blocks);
      return { ...problem, blockId, blockName: this.blockName(blockId) };
    });
    this.mark(problems);

    let preview = "";
    this.lines = [];
    try {
      const generated = generateLines(program, DEFINITIONS, { allowEmpty: true });
      preview = generated.python;
      this.lines = generated.owners.map((owner) => owner && owners.get(owner));
    } catch (error) {
      if (!(error instanceof ProgramError)) throw error;
    }
    const kept = this.kept.filter(({ blockId }) => blockId && this.workspace.getBlockById(blockId));
    this.state = { program, python: problems.length > 0 ? null : preview, preview, problems, kept, advice: this.advice };
  }

  /** Warning icons are not edits, so they stay out of the undo history. */
  private mark(problems: EditorProblem[]): void {
    const warnings = new Map<string, string[]>();
    for (const { blockId, message } of problems) {
      if (blockId) warnings.set(blockId, [...(warnings.get(blockId) ?? []), message]);
    }
    Blockly.Events.disable();
    for (const block of this.workspace.getAllBlocks(false)) block.setWarningText(warnings.get(block.id)?.join("\n") ?? null);
    Blockly.Events.enable();
  }

  /** The words of a block before its first input, or the start of its text. */
  private blockName(blockId: string | undefined): string {
    const block = blockId ? this.workspace.getBlockById(blockId) : null;
    const label = block ? (DEFINITIONS.blocks.get(definitionId(block.type))?.label ?? "") : "";
    return (label.split(/[{:]/)[0] as string).trim() || block?.toString(NAME_LENGTH) || "value";
  }
}

export function createEditor(element: HTMLElement, options: EditorOptions = {}): Editor {
  return new Editor(element, options);
}
