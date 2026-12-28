import { InputValue } from "../generator/types";
import { Node } from "./syntax";

export const EMPTY_SLOT = "_____";
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "\\": "\\", '"': '"', "'": "'" };
const NUMBER = /^([0-9]+\.?[0-9]*|\.[0-9]+)(e[+-]?[0-9]+)?$/i;

/** The value of a plain string literal, or null for any other kind of string. */
export function stringValue(source: string): string | null {
  const [, quote, text] = /^("|')([^\n]*)\1$/.exec(source) ?? [];
  if (quote === undefined || text === undefined || source.startsWith(quote.repeat(3))) return null;
  let known = true;
  const value = text.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_match, code: string) => {
    if (code.length > 1) return String.fromCharCode(parseInt(code.slice(1), 16));
    if (ESCAPES[code] === undefined) known = false;
    return ESCAPES[code] ?? "";
  });
  return known ? value : null;
}

/** A decimal number that keeps its value as a JSON number, or null. */
export function numberValue(source: string): number | null {
  if (!NUMBER.test(source)) return null;
  const value = Number(source);
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null;
}

/** The saved value of a literal, null for an empty slot, or undefined for any other code. */
export function literal(node: Node): InputValue | undefined {
  if (node.kind === "number") return numberValue(node.text) ?? undefined;
  if (node.kind === "unary" && node.text === "-") {
    const value = literal(node.children[0] as Node);
    return typeof value === "number" && value > 0 ? -value : undefined;
  }
  if (node.kind === "string") return stringValue(node.text) ?? undefined;
  if (node.kind === "constant" && node.text !== "None") return node.text === "True";
  if (node.kind === "name" && node.text === EMPTY_SLOT) return null;
  if (node.kind !== "list") return undefined;
  const items = node.children.map(literal);
  return items.includes(undefined) ? undefined : (items as InputValue[]);
}
