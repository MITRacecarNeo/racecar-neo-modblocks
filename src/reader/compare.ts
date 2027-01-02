/** Python with the same meaning: spacing, comments, and other ways to write a value do not count. */

import { numberValue, stringValue } from "./literal";
import { Node } from "./syntax";

export function isText(statement: Node): boolean {
  const [value] = statement.children;
  return statement.kind === "expression" && (value?.kind === "string" || (value?.kind === "other" && /^("""|''')/.test(value.text)));
}

/** Statements that do something. "global" is checked by the reader. */
function active(body: Node): Node[] {
  return body.children.filter((statement) => !["pass", "global"].includes(statement.kind) && !isText(statement));
}

export interface CallSettings {
  /** Default values by name, in the order that a block writes them. */
  defaults: Map<string, Node>;
  /** Names of the arguments that can come without a name, after the fixed ones. */
  positional: string[];
  /** Number of arguments before the optional ones. */
  fixed: number;
}

/** Optional arguments of each function that a block calls with them. */
export type Settings = Map<string, CallSettings>;

const NO_SETTINGS: Settings = new Map();

/** Values that the library uses for arguments that are left out, by position. */
const DEFAULTS: Record<string, Record<number, string>> = {
  draw_circle: { 2: "rc_utils.ColorBGR.yellow.value", 3: "6" },
  draw_contour: { 2: "rc_utils.ColorBGR.green.value" },
};
/** Functions where f(a, b[0], b[1]) and f(a, *b) are the same. */
const PAIRS = ["crop", "find_contours"];

/** Code made of names, attributes, and items, which gives the same value each time. Null for other code. */
export function plain(node: Node): string | null {
  const [target, index] = node.children;
  if (node.kind === "name") return node.text;
  if (node.kind === "number") return String(numberValue(node.text) ?? node.text);
  if (!target || !["attribute", "index"].includes(node.kind) || node.children.length > 2) return null;
  const [start, item] = [plain(target), index ? plain(index) : ""];
  if (start === null || item === null) return null;
  return node.kind === "attribute" ? `${start}.${node.text}` : `${start}[${item}]`;
}

/** The name of an optional argument, which its place can give. index counts the arguments from 0. */
export function argumentName(part: Node, index: number, { positional, fixed }: CallSettings): string | undefined {
  if (part.kind === "keyword") return part.text;
  return part.kind === "star" ? undefined : positional[index - fixed];
}

/** The parts of a call, without optional arguments that have their default, and with the others in one order. */
function withoutDefaults(node: Node, settings: Settings): Node[] {
  const found = settings.get(plain(node.children[0] as Node) ?? "");
  if (!found) return node.children;
  const { defaults } = found;
  const parts = node.children.map((part, i): Node => {
    const name = i > 0 && part.kind !== "keyword" ? argumentName(part, i - 1, found) : undefined;
    return name === undefined ? part : { ...part, kind: "keyword", text: name, children: [part] };
  });
  const order = [...defaults.keys()];
  const isSetting = (part: Node): boolean => part.kind === "keyword" && defaults.has(part.text);
  const changed = parts.filter((part) => isSetting(part) && difference(part.children[0] as Node, defaults.get(part.text)));
  return [...parts.filter((part) => !isSetting(part)), ...changed.sort((a, b) => order.indexOf(a.text) - order.indexOf(b.text))];
}

/** The parts of a call, without arguments that change nothing. */
function call(node: Node, settings: Settings): Node[] {
  const [target, ...values] = withoutDefaults(node, settings) as [Node, ...Node[]];
  if (target.kind !== "attribute" || target.children[0]?.text !== "rc_utils") return [target, ...values];
  const defaults = DEFAULTS[target.text] ?? {};
  while (defaults[values.length - 1] !== undefined && plain(values[values.length - 1] as Node) === defaults[values.length - 1]) values.pop();
  const [first, a, b] = values;
  if (PAIRS.includes(target.text) && values.length === 3 && first && a && b) {
    const [name, other] = [plain(a), plain(b)];
    const pair = a.children[0];
    if (pair && name && a.kind === "index" && name.endsWith("[0]") && other === `${name.slice(0, -3)}[1]`) {
      return [target, first, { kind: "star", text: "", children: [pair], from: a.from, to: b.to }];
    }
  }
  return [target, ...values];
}

export function text(node: Node): string {
  switch (node.kind) {
    case "number":
      return String(numberValue(node.text) ?? node.text);
    case "string":
      return JSON.stringify(stringValue(node.text) ?? node.text);
    case "other":
      return node.text.replace(/\s*\n\s*/g, " ");
    case "code":
      return node.text.replace(/[ \t]+(?=\n|$)/g, "").trimEnd();
    case "body":
      return "";
  }
  return node.text;
}

function children(node: Node, settings: Settings): Node[] {
  if (node.kind === "body") return active(node);
  if (node.kind === "call") return call(node, settings);
  if (node.kind === "if") {
    const [, , otherwise] = node.children;
    return otherwise && active(otherwise).length === 0 ? node.children.slice(0, 2) : node.children;
  }
  if (node.kind === "for") {
    // The reader keeps a loop as code when it could change the list it goes through.
    const [target, items, body] = node.children as [Node, Node, Node];
    const [name, copied] = items.children;
    const copy = items.kind === "call" && name?.text === "list" && items.children.length === 2;
    return [target, copy ? (copied as Node) : items, body];
  }
  return node.children;
}

/** The first part of a that b does not have, or null when both mean the same. */
export function difference(a: Node, b: Node | undefined, settings = NO_SETTINGS): Node | null {
  if (!b || a.kind !== b.kind || text(a) !== text(b)) return a;
  const [mine, others] = [children(a, settings), children(b, settings)];
  for (const [i, child] of mine.entries()) {
    const found = difference(child, others[i], settings);
    if (found) return found;
  }
  return others.length > mine.length ? (mine[mine.length - 1] ?? a) : null;
}
