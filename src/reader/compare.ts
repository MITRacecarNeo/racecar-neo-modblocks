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

function text(node: Node): string {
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

function children(node: Node): Node[] {
  if (node.kind === "body") return active(node);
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
export function difference(a: Node, b: Node | undefined): Node | null {
  if (!b || a.kind !== b.kind || text(a) !== text(b)) return a;
  const [mine, others] = [children(a), children(b)];
  for (const [i, child] of mine.entries()) {
    const found = difference(child, others[i]);
    if (found) return found;
  }
  return others.length > mine.length ? (mine[mine.length - 1] ?? a) : null;
}
