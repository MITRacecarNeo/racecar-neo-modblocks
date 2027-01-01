import * as Blockly from "blockly/core";

import { LIBRARY } from "../generator/definitions";
import { joinedBlock, Owner } from "../generator/generate";
import { Block, BlockDefinition, FunctionStack, InputDefinition, InputValue, Program, ValueType, Variable } from "../generator/types";
import { mayStayEmpty } from "../generator/validate";
import {
  blockType,
  BOOLEAN,
  bodyInput,
  definitionId,
  isField,
  isStacked,
  itemInput,
  JSON_VALUE,
  LIST,
  NO_CHOICE,
  NUMBER,
  POINT,
  PYTHON,
  SHARED,
  TEXT,
} from "./blocks";
import { BranchBlock, branchInput, joinedBody } from "./branches";
import { DEFINITIONS } from "./definitions";
import { hasMoreSettings } from "./settings";

type State = Blockly.serialization.blocks.State;

const GAP = 32;
export const MARGIN = 32;

export function emptyProgram(): Program {
  return {
    format: "racecar-neo-modblocks",
    version: 1,
    library: LIBRARY,
    variables: [],
    program: { start: [], update: [], functions: [] },
  };
}

function definitionOf(id: string): BlockDefinition {
  const definition = DEFINITIONS.blocks.get(id);
  if (!definition) throw new Error(`Unknown block "${id}".`);
  return definition;
}

// Saved program to workspace

function literalState(value: InputValue): State {
  if (typeof value === "number") return { type: NUMBER, fields: { value } };
  if (typeof value === "string") return { type: TEXT, fields: { value } };
  if (typeof value === "boolean") return { type: BOOLEAN, fields: { value: String(value) } };
  return { type: JSON_VALUE, fields: { value: JSON.stringify(value) } };
}

function isObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLiteral(value: InputValue): boolean {
  return typeof value !== "object" || Array.isArray(value);
}

function newPoint(): Block {
  const inputs = Object.entries(definitionOf(POINT).inputs).map(([name, input]) => [name, input.default]);
  return { block: POINT, inputs: Object.fromEntries(inputs) as Record<string, InputValue> };
}

/** The value a new block starts with; it returns when a plugged-in block is removed. */
export function defaultShadow(input: InputDefinition): State | undefined {
  if (input.type === "point") return blockState(newPoint());
  // Blockly has no fixed list value: a list is a block that the toolbox plugs in.
  if (input.type === "list") return undefined;
  if (isObject(input.default)) return blockState(input.default as Block);
  if (input.default === null) return undefined;
  if (input.default !== undefined) return literalState(input.default as InputValue);
  if (input.type === "any" || input.type === "number") return literalState(0);
  return undefined;
}

export function listState(items: InputValue[], type: ValueType = "any"): State {
  const values = items.map((item) => valueState(item, { type }) ?? {});
  const inputs = Object.fromEntries(values.map((value, i) => [itemInput(i), value]));
  const inline = !isStacked(values.map(({ block, shadow }) => (block ?? shadow)?.type));
  return { type: LIST, inline, extraState: { items: items.length }, inputs };
}

function valueState(value: InputValue, input: InputDefinition): { shadow?: State; block?: State } | undefined {
  if (value === null) return undefined;
  if (Array.isArray(value) && input.type !== "color") return { shadow: defaultShadow(input), block: listState(value, input.items) };
  // A person can take a block out of its slot, but not a shadow.
  if (isLiteral(value)) return mayStayEmpty(input) ? { block: literalState(value) } : { shadow: literalState(value) };
  return { shadow: defaultShadow(input), block: blockState(value as Block) };
}

export function blockState(block: Block): State {
  const definition = definitionOf(block.block);
  const joined = joinedBody(definition);
  // Each later part of the chain is a branch of the first block.
  const chain = [block];
  for (let next = joined && joinedBlock(block, joined); joined && next; next = joinedBlock(next, joined)) chain.push(next);
  const last = chain[chain.length - 1] as Block;
  const showOptional = (definition.bodies ?? []).some((body) => body.optional && last.bodies?.[body.name]);
  const state: State = { type: blockType(block.block, showOptional), fields: {}, inputs: {} };
  if (chain.length > 1) state.extraState = { branches: chain.length - 1 };
  if (hasMoreSettings(definition, block.inputs)) state.extraState = { more: true };
  const inputs = state.inputs as Record<string, object>;
  chain.forEach((part, i) => {
    const place = (name: string): string => (i === 0 ? name : branchInput(i - 1, name));
    for (const [name, input] of Object.entries(definition.inputs)) {
      const value = part.inputs?.[name] ?? null;
      if (isField(input)) (state.fields as Record<string, unknown>)[name] = value === null ? NO_CHOICE : value;
      else {
        const connected = valueState(value, input);
        if (connected) inputs[place(name)] = connected;
      }
    }
    for (const body of definition.bodies ?? []) {
      if (body === joined && part !== last) continue;
      const stack = stackState(part.bodies?.[body.name] ?? []);
      if (stack) inputs[body === joined ? bodyInput(body.name) : place(bodyInput(body.name))] = { block: stack };
    }
  });
  return state;
}

function stackState(blocks: Block[]): State | undefined {
  let next: State | undefined;
  for (const block of [...blocks].reverse()) {
    const state = blockState(block);
    if (next) state.next = { block: next };
    next = state;
  }
  return next;
}

export function loadProgram(program: Program, workspace: Blockly.WorkspaceSvg): void {
  const { start, update, update_slow: updateSlow, functions } = program.program;
  const event = (type: string, blocks: Block[], extra: Partial<State> = {}): State => {
    const stack = stackState(blocks);
    return { type, ...extra, ...(stack ? { next: { block: stack } } : {}) };
  };
  const left: [string, State][] = [];
  for (const { name, value } of program.variables) {
    const inputs = { value: valueState(value, { type: "any" }) ?? {} };
    left.push([`variables.${name}`, { type: SHARED, fields: { name }, inputs }]);
  }
  left.push(["start", event("event.start", start, { deletable: false })]);
  left.push(["update", event("event.update", update, { deletable: false })]);
  if (updateSlow) left.push(["update_slow", event("event.update_slow", updateSlow)]);
  const right: [string, State][] = functions.map((entry) => [
    `functions.${entry.name}`,
    event("event.function", entry.body, { fields: { name: entry.name } }),
  ]);
  // A whole file header can be here, so it goes to the side of the blocks.
  const code: [string, State][] = program.python === undefined ? [] : [["python", { type: PYTHON, fields: { code: program.python } }]];

  Blockly.Events.setGroup(true);
  try {
    workspace.clear();
    let order = 0;
    let x = MARGIN;
    for (const column of [left, right, code]) {
      let y = MARGIN;
      let end = x;
      for (const [name, state] of column) {
        const position = program.layout?.[name] ?? { x, y };
        // data keeps the file order of variables and functions.
        const block = Blockly.serialization.blocks.append({ ...state, ...position, data: String(order++) }, workspace);
        const { height, width } = (block as Blockly.BlockSvg).getHeightWidth();
        y = Math.max(y, position.y + height + GAP);
        end = Math.max(end, position.x + width + GAP);
      }
      x = end;
    }
  } finally {
    Blockly.Events.setGroup(false);
  }
}

// Workspace to saved program

export interface Snapshot {
  program: Program;
  /** Location in the saved program to workspace block id. */
  blocks: Map<string, string>;
  /** Part of the saved program to workspace block id. */
  owners: Map<Owner, string>;
  /** Blocks outside every stack. The saved program does not hold them. */
  loose: Blockly.BlockSvg[];
}

class Reader {
  readonly blocks = new Map<string, string>();
  readonly owners = new Map<Owner, string>();

  stack(first: Blockly.Block | null, path: string): Block[] {
    const result: Block[] = [];
    for (let block = first; block; block = block.getNextBlock()) {
      if (!block.isInsertionMarker()) result.push(this.block(block, `${path}[${result.length}]`));
    }
    return result;
  }

  /** part counts the branches of one block: each becomes an if inside the else before it. */
  block(block: Blockly.Block, path: string, part = 0): Block {
    this.blocks.set(path, block.id);
    const definition = definitionOf(definitionId(block.type));
    const result: Block = { block: definition.id };
    this.owners.set(result, block.id);
    const place = (name: string): string => (part === 0 ? name : branchInput(part - 1, name));
    const names = Object.keys(definition.inputs);
    if (names.length > 0) {
      result.inputs = {};
      for (const name of names) {
        const input = definition.inputs[name] as InputDefinition;
        result.inputs[name] = isField(input)
          ? this.field(block, name, input)
          : this.value(block.getInputTargetBlock(place(name)), `${path}.inputs.${name}`);
      }
    }
    if (definition.bodies) {
      result.bodies = {};
      for (const body of definition.bodies) {
        const at = `${path}.bodies.${body.name}`;
        if (body.joined && part < (block as BranchBlock).branches) {
          result.bodies[body.name] = [this.block(block, `${at}[0]`, part + 1)];
          continue;
        }
        const name = body.joined ? bodyInput(body.name) : place(bodyInput(body.name));
        if (block.getInput(name)) result.bodies[body.name] = this.stack(block.getInputTargetBlock(name), at);
      }
    }
    return result;
  }

  value(block: Blockly.Block | null, path: string): InputValue {
    if (!block || block.isInsertionMarker()) return null;
    const value: unknown = block.getFieldValue("value");
    if (block.type === NUMBER) return Number(value);
    if (block.type === TEXT) return String(value);
    if (block.type === BOOLEAN) return value === "true";
    if (block.type === JSON_VALUE) return JSON.parse(String(value)) as InputValue;
    if (block.type === LIST) {
      this.blocks.set(path, block.id);
      const items = block.inputList.filter((input) => input.connection);
      return items.map((input, i) => this.value(input.connection?.targetBlock() ?? null, `${path}[${i}]`));
    }
    return this.block(block, path);
  }

  private field(block: Blockly.Block, name: string, input: InputDefinition): InputValue {
    const value = String(block.getFieldValue(name));
    return value === NO_CHOICE && input.type !== "code" && input.type !== "comment" ? null : value;
  }
}

export function readWorkspace(workspace: Blockly.WorkspaceSvg, library: string): Snapshot {
  const reader = new Reader();
  const program = emptyProgram();
  const layout: NonNullable<Program["layout"]> = {};
  const loose: Blockly.BlockSvg[] = [];
  const variables: Variable[] = [];
  const functions: FunctionStack[] = [];
  let python: string | undefined;

  const order = (block: Blockly.Block): number => (block.data === null ? Infinity : Number(block.data));
  const tops = workspace.getTopBlocks(true).filter((block) => !block.isInsertionMarker());
  const sorted = tops
    .map((block, i) => ({ block, i }))
    .sort((a, b) => (order(a.block) === order(b.block) ? a.i - b.i : order(a.block) - order(b.block)))
    .map((entry) => entry.block);

  for (const block of sorted) {
    const { x, y } = block.getRelativeToSurfaceXY();
    const place = (name: string): void => {
      layout[name] = { x: Math.round(x), y: Math.round(y) };
    };
    const name = String(block.getFieldValue("name"));
    const next = block.getNextBlock();
    if (block.type === "event.start") {
      program.program.start = reader.stack(next, "program.start");
      place("start");
    } else if (block.type === "event.update") {
      program.program.update = reader.stack(next, "program.update");
      place("update");
    } else if (block.type === "event.update_slow") {
      program.program.update_slow = reader.stack(next, "program.update_slow");
      place("update_slow");
    } else if (block.type === "event.function") {
      const path = `program.functions[${functions.length}]`;
      reader.blocks.set(path, block.id);
      const entry = { name, body: reader.stack(next, `${path}.body`) };
      reader.owners.set(entry, block.id);
      functions.push(entry);
      place(`functions.${name}`);
    } else if (block.type === PYTHON) {
      reader.blocks.set("python", block.id);
      python = String(block.getFieldValue("code"));
      place("python");
    } else if (block.type === SHARED) {
      const path = `variables[${variables.length}]`;
      reader.blocks.set(path, block.id);
      const entry = { name, value: reader.value(block.getInputTargetBlock("value"), `${path}.value`) };
      reader.owners.set(entry, block.id);
      variables.push(entry);
      place(`variables.${name}`);
    } else {
      loose.push(block);
    }
  }
  // Key order matches docs/program-format.md.
  const { format, version } = program;
  const { start, update, update_slow: updateSlow } = program.program;
  const result: Program = {
    format,
    version,
    library,
    ...(python === undefined ? {} : { python }),
    variables,
    program: { start, update, ...(updateSlow ? { update_slow: updateSlow } : {}), functions },
    layout,
  };
  const code = reader.blocks.get("python");
  if (code) reader.owners.set(result, code);
  return { program: result, blocks: reader.blocks, owners: reader.owners, loose };
}

/** The innermost block that holds a problem's location. */
export function blockAt(path: string, blocks: Map<string, string>): string | undefined {
  let best = "";
  for (const key of blocks.keys()) {
    const next = path[key.length];
    if (path.startsWith(key) && (next === undefined || next === "." || next === "[") && key.length > best.length) best = key;
  }
  return blocks.get(best);
}
