/** Block definitions as syntax trees that Python code can match. */

import { BlockDefinition, Definitions, InputValue } from "../generator/types";
import { difference, text as textOf } from "./compare";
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
  for (const [name, input] of Object.entries(definition.inputs)) {
    const slot = `{${name}}`;
    result = result.flatMap((source) => {
      const put = (code: string): Source => ({ ...source, text: source.text.split(slot).join(code) });
      if (name in source.fixed) return [source];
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

export function buildPatterns(definitions: Definitions): Patterns {
  const patterns: Patterns = { statements: new Map(), values: new Map() };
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
      const target = isValue ? patterns.values : patterns.statements;
      const key = keyOf(tree);
      target.set(key, [...(target.get(key) ?? []), { definition, tree, choices, fixed }]);
    }
  }
  return patterns;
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
