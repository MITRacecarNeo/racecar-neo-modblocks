/** Block definitions as syntax trees that Python code can match. */

import { inputCode, withoutArgument } from "../generator/generate";
import { BlockDefinition, Definitions, InputValue } from "../generator/types";
import { argumentName, CallSettings, difference, plain, Settings, text as textOf } from "./compare";
import { EMPTY_SLOT } from "./literal";
import { Node, parsePython, PythonError } from "./syntax";

const SLOT = "slot_";
/** Blocks that hold code or text, which no pattern describes. */
const WITHOUT_PATTERN = ["python.code", "python.expression", "python.comment", "text.join"];

export interface Pattern {
  definition: BlockDefinition;
  tree: Node;
  /** The option that each choice input has in this pattern. */
  choices: Record<string, string | null>;
  /** Inputs that this pattern leaves out. */
  fixed: Record<string, InputValue>;
}

export type Slots = Map<string, Node | Node[]>;

export interface Patterns {
  statements: Map<string, Pattern[]>;
  values: Map<string, Pattern[]>;
  settings: Settings;
  /** Code of each option of a choice that is an optional argument, by block and input. */
  options: Map<string, [string, Node][]>;
}

/** Trees with different keys never match, unless one side is a slot. */
export function keyOf(node: Node): string {
  const named = ["call", "expression", "index"].includes(node.kind) ? (node.children[0] as Node) : null;
  if (!named) return `${node.kind} ${["name", "number", "string", "other"].includes(node.kind) ? "" : node.text}`;
  return `${node.kind} ${named.kind === "attribute" ? named.text : named.kind === "call" ? keyOf(named) : ""}`;
}

type Source = Pick<Pattern, "choices" | "fixed"> & { text: string };

function sources(definition: BlockDefinition): Source[] {
  const bodies = definition.bodies?.map((body) => `${body.python}\n    pass`).join("\n");
  const also = (definition.also ?? []).map((entry) => (typeof entry === "string" ? { python: entry, inputs: {} } : entry));
  let result: Source[] = [{ text: definition.python ?? bodies ?? "", choices: {}, fixed: {} }];
  for (const { python, inputs } of also) result.push({ text: bodies === undefined ? python : `${python}\n    pass`, choices: {}, fixed: inputs });
  const fixed: Record<string, InputValue> = {};
  let shorter = definition.python ?? "";
  for (const [name, input] of Object.entries(definition.inputs).filter(([, entry]) => entry.trailing).reverse()) {
    shorter = withoutArgument(shorter, name);
    fixed[name] = input.default as InputValue;
    result.push({ text: shorter, choices: {}, fixed: { ...fixed } });
  }
  for (const [name, input] of Object.entries(definition.inputs)) {
    const slot = `{${name}}`;
    result = result.flatMap((source) => {
      const put = (code: string): Source => ({ ...source, text: source.text.split(slot).join(code) });
      if (name in source.fixed) return [source];
      if (input.keyword) return [put(`${input.keyword}=${SLOT}${name}`)];
      if (input.pair) return [put(`*${SLOT}${name}`), put(`${SLOT}${name}[0], ${SLOT}${name}[1]`)];
      if (input.type !== "choice") return [put(SLOT + name)];
      return [...(input.options ?? []), null].map((option) => ({
        ...put(option === null ? EMPTY_SLOT : (input.python?.[option] ?? option)),
        choices: { ...source.choices, [name]: option },
      }));
    });
  }
  return result;
}

function parseValue(code: string): Node {
  return (parsePython(`${code}\n`).body.children[0] as Node).children[0] as Node;
}

/** Adds the optional arguments of a block's call, in the order that the block writes them. */
function addSettings(definition: BlockDefinition, call: Node, definitions: Definitions, patterns: Patterns): void {
  const target = plain(call.children[0] as Node);
  const names = Object.values(definition.inputs).flatMap((input) => (input.positional && input.keyword ? [input.keyword] : []));
  const fixed = call.children.filter((part) => settingOf(part, definition) === undefined).length - 1;
  for (const part of call.children) {
    const name = settingOf(part, definition);
    const input = name === undefined ? undefined : definition.inputs[name];
    if (!target || !input?.keyword) continue;
    const found: CallSettings = patterns.settings.get(target) ?? { defaults: new Map(), positional: names, fixed };
    // An empty slot leaves the argument out, and the library then uses None.
    const code = input.default === null ? "None" : inputCode(input.default as InputValue, input, definitions);
    found.defaults.set(input.keyword, parseValue(code));
    patterns.settings.set(target, found);
    if (input.type !== "choice") continue;
    const options = (input.options ?? []).map((option): [string, Node] => [option, parseValue(inputCode(option, input, definitions))]);
    patterns.options.set(`${definition.id} ${name}`, options);
  }
}

export function buildPatterns(definitions: Definitions): Patterns {
  const patterns: Patterns = { statements: new Map(), values: new Map(), settings: new Map(), options: new Map() };
  for (const definition of definitions.blocks.values()) {
    if (definition.kind === "event" || WITHOUT_PATTERN.includes(definition.id)) continue;
    for (const { text, choices, fixed } of sources(definition)) {
      let tree: Node;
      try {
        tree = parsePython(`${text}\n`).body.children[0] as Node;
      } catch (error) {
        // An empty choice in place of an operator is not Python.
        if (error instanceof PythonError) continue;
        throw error;
      }
      const isValue = definition.kind === "value";
      if (isValue) tree = tree.children[0] as Node;
      const call = tree.kind === "expression" ? (tree.children[0] as Node) : tree;
      if (call.kind === "call") addSettings(definition, call, definitions, patterns);
      const target = isValue ? patterns.values : patterns.statements;
      const key = keyOf(tree);
      target.set(key, [...(target.get(key) ?? []), { definition, tree, choices, fixed }]);
    }
  }
  return patterns;
}

/** The input of an optional argument in a pattern. */
function settingOf(part: Node, definition: BlockDefinition): string | undefined {
  const name = part.kind === "keyword" ? part.children[0]?.text.slice(SLOT.length) : undefined;
  return name !== undefined && definition.inputs[name]?.keyword === part.text ? name : undefined;
}

function hasCall(node: Node): boolean {
  return ["call", "other"].includes(node.kind) || node.children.some(hasCall);
}

/** A call with any of its optional arguments, in any order. The slots of the others stay empty. */
function matchesCall(pattern: Node, code: Node, definition: BlockDefinition, slots: Slots): boolean {
  const settings = pattern.children.filter((part) => settingOf(part, definition) !== undefined);
  const fixed = pattern.children.filter((part) => !settings.includes(part));
  const given = code.children.slice(fixed.length);
  const positional = Object.values(definition.inputs).flatMap((input) => (input.positional && input.keyword ? [input.keyword] : []));
  const places = given.map((part, i) => {
    const name = argumentName(part, i, { defaults: new Map(), positional, fixed: 0 });
    return settings.findIndex((setting) => setting.text === name);
  });
  if (code.children.length < fixed.length || places.includes(-1) || new Set(places).size < places.length) return false;
  // The block writes its own order, which would change the order of the calls inside.
  const sorted = places.every((place, i) => i === 0 || place > (places[i - 1] as number));
  if (!sorted && given.filter(hasCall).length > 1) return false;
  return (
    fixed.every((part, i) => matches(part, code.children[i] as Node, definition, slots)) &&
    given.every((part, i) => {
      const setting = settings[places[i] as number] as Node;
      return part.kind === "keyword" ? matches(setting, part, definition, slots) : matches(setting.children[0] as Node, part, definition, slots);
    })
  );
}

/** Fills slots and returns true when code has the shape of a pattern. Stacks are not compared. */
export function matches(pattern: Node, code: Node, definition: BlockDefinition, slots: Slots): boolean {
  if (pattern.kind === "name" && pattern.text.startsWith(SLOT)) {
    const name = pattern.text.slice(SLOT.length);
    const other = slots.get(name);
    slots.set(name, code);
    return other === undefined || (!Array.isArray(other) && !difference(other, code));
  }
  if (pattern.kind !== code.kind || textOf(pattern) !== textOf(code)) return false;
  if (pattern.kind === "body") return true;
  if (pattern.kind === "call" && pattern.children.some((part) => settingOf(part, definition) !== undefined)) {
    return matchesCall(pattern, code, definition, slots);
  }
  const last = pattern.children[pattern.children.length - 1];
  const spread = last?.kind === "name" && last.text.startsWith(SLOT) ? last.text.slice(SLOT.length) : "";
  if (definition.inputs[spread]?.spread) {
    const start = pattern.children.length - 1;
    slots.set(spread, code.children.slice(start));
    return pattern.children.slice(0, start).every((child, i) => {
      const other = code.children[i];
      return other !== undefined && matches(child, other, definition, slots);
    });
  }
  const optional = definition.bodies?.filter((body) => body.optional).length ?? 0;
  const missing = pattern.children.length - code.children.length;
  if (missing < 0 || missing > (last?.kind === "body" ? optional : 0)) return false;
  return code.children.every((child, i) => matches(pattern.children[i] as Node, child, definition, slots));
}
