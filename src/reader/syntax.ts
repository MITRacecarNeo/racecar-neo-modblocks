/** Python source to a small syntax tree. A statement without a place in it is "code", an expression is "other". */

import { parser } from "@lezer/python";

import { dedent } from "../generator/lines";
import { Problem } from "../generator/types";
import { literal, stringValue } from "./literal";

/** children of a statement with stacks end with its "body" nodes. */
export interface Node {
  kind: string;
  /** A name, an operator, or the source of a literal, "code", or "other" node. */
  text: string;
  children: Node[];
  from: number;
  to: number;
  /** The place inside parentheses around the node. */
  inner?: { from: number; to: number };
  /** For "code" and "other": names it gives a value to, and names it needs when it runs. */
  sets?: string[];
  uses?: string[];
}

export interface Comment {
  from: number;
  to: number;
  column: number;
  /** Nothing but space comes before it on its line. */
  ownLine: boolean;
}

export interface Module {
  source: string;
  body: Node;
  comments: Comment[];
}

type Tree = ReturnType<typeof parser.parse>["topNode"];

export class PythonError extends Error {
  constructor(readonly problems: Problem[]) {
    super(problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n"));
  }
}

export function lineOf(source: string, position: number): number {
  return source.slice(0, position).split("\n").length;
}

export function columnOf(source: string, position: number): number {
  return position - (source.lastIndexOf("\n", position - 1) + 1);
}

/** Precedence of the operators with two sides, from loosest to tightest. */
const LEVELS = [["or"], ["and"], [], ["in", "not in", "is", "is not", "<", "<=", ">", ">=", "!=", "=="], ["|"], ["^"], ["&"], ["<<", ">>"], ["+", "-"], ["*", "/", "//", "%", "@"], [], ["**"]];
const NOT = 2;
const COMPARE = 3;
const SIGN = 10;
const POWER = 11;

function levelOf(operator: string): number {
  return LEVELS.findIndex((operators) => operators.includes(operator));
}

function children(tree: Tree): Tree[] {
  const result: Tree[] = [];
  for (let child = tree.firstChild; child; child = child.nextSibling) if (child.name !== "Comment") result.push(child);
  return result;
}

/** Collects the names that a statement sets, and the names it needs before any function in it is called. */
function scan(tree: Tree, source: string, sets: Set<string>, uses: Set<string>): void {
  const text = (part: Tree): string => source.slice(part.from, part.to);
  const target = (part: Tree): void => {
    if (part.name === "VariableName") sets.add(text(part));
    else if (["TupleExpression", "ArrayExpression", "ParenthesizedExpression"].includes(part.name)) children(part).forEach(target);
    else scan(part, source, sets, uses);
  };
  const parts = children(tree);
  const until = (names: string[]): number => parts.map((part) => names.includes(part.name)).lastIndexOf(true);
  switch (tree.name) {
    case "VariableName":
      uses.add(text(tree));
      return;
    case "ScopeStatement":
    case "LambdaExpression":
      return;
    case "ParamList":
      parts.forEach((part, i) => part.name !== "VariableName" || parts[i - 1]?.name === "AssignOp" ? scan(part, source, sets, uses) : null);
      return;
    case "FunctionDefinition":
    case "ClassDefinition":
      parts.forEach((part) => {
        if (part.name === "VariableName") sets.add(text(part));
        else if (part.name !== "Body") scan(part, source, sets, uses);
        else if (tree.name === "ClassDefinition") scan(part, source, new Set(), uses);
      });
      return;
    case "AssignStatement":
    case "ForStatement":
    case "NamedExpression": {
      const end = tree.name === "ForStatement" ? parts.findIndex((part) => part.name === "in") : Math.max(until(["AssignOp"]), 1);
      parts.forEach((part, i) => (i < end ? target(part) : scan(part, source, sets, uses)));
      return;
    }
    case "ImportStatement":
      parts.forEach(target);
      return;
    case "DeleteStatement":
      parts.forEach(target);
      break;
  }
  parts.forEach((part, i) => {
    if (parts[i - 1]?.name === "as" || (tree.name === "UpdateStatement" && i === 0)) target(part);
    scan(part, source, sets, uses);
  });
}

class Builder {
  constructor(private readonly source: string) {}

  private text(tree: Tree): string {
    return this.source.slice(tree.from, tree.to);
  }

  private node(tree: Tree, kind: string, text = "", nodes: Node[] = []): Node {
    return { kind, text, children: nodes, from: tree.from, to: tree.to };
  }

  private names(tree: Tree): { sets: string[]; uses: string[] } {
    const [sets, uses] = [new Set<string>(), new Set<string>()];
    scan(tree, this.source, sets, uses);
    return { sets: [...sets], uses: [...uses] };
  }

  private other(tree: Tree): Node {
    return { ...this.node(tree, "other", this.text(tree)), ...this.names(tree) };
  }

  body(tree: Tree): Node {
    const statements = children(tree)
      .flatMap((child) => (child.name === "StatementGroup" ? children(child) : [child]))
      .filter((child) => ![":", ";"].includes(child.name));
    return this.node(tree, "body", "", statements.flatMap((child) => this.assignments(child) ?? [this.statement(child)]));
  }

  /** a = b = 0 and a, b = 0, 0 as single assignments. Only for literals, where the order has no effect. */
  private assignments(tree: Tree): Node[] | null {
    if (tree.name !== "AssignStatement") return null;
    const groups: Tree[][] = [[]];
    for (const part of children(tree)) {
      if (part.name === "AssignOp") groups.push([]);
      else if (part.name !== ",") groups[groups.length - 1]?.push(part);
    }
    const values = groups.pop()?.map((part) => this.expression(part)) ?? [];
    const single = groups.length === 1 && groups[0]?.length === 1;
    if (single || values.some((value) => literal(value) === undefined)) return null;
    if (groups.some((group) => group.length !== values.length || group.some((part) => part.name !== "VariableName"))) return null;
    // Two lists with one name each would become one shared list.
    if (groups.length > 1 && values.some((value) => value.kind === "list")) return null;
    return groups.flatMap((group) => group.map((part, i) => this.node(tree, "assign", "", [this.expression(part), values[i] as Node])));
  }

  private code(tree: Tree): Node {
    const code = dedent(this.text(tree), columnOf(this.source, tree.from));
    return { ...this.node(tree, "code", code), ...this.names(tree) };
  }

  private statement(tree: Tree): Node {
    const parts = children(tree);
    const names = parts.map((part) => part.name);
    const at = (i: number): Tree => parts[i] as Tree;
    switch (tree.name) {
      case "ExpressionStatement":
        return this.node(tree, "expression", "", [this.expression(at(0))]);
      case "PassStatement":
        return this.node(tree, "pass");
      case "ScopeStatement":
        if (names[0] !== "global") break;
        return this.node(tree, "global", "", parts.filter((part) => part.name === "VariableName").map((part) => this.expression(part)));
      case "AssignStatement":
        if (names[1] === "TypeDef" && names[0] === "VariableName" && parts.length === 4) parts.splice(1, 1);
        return this.assignment(tree, parts) ?? this.code(tree);
      case "UpdateStatement":
        if (parts.length !== 3) break;
        return this.node(tree, "update", this.text(at(1)), [this.expression(at(0)), this.expression(at(2))]);
      case "IfStatement":
        return this.condition(tree, parts);
      case "ForStatement":
        if (names.join(" ").includes("else") || parts.length !== 5 || names[2] !== "in" || names[1] !== "VariableName") break;
        return this.node(tree, "for", "", [this.expression(at(1)), this.expression(at(3)), this.body(at(4))]);
      case "FunctionDefinition":
        if (names[3] === "TypeDef") parts.splice(3, 1);
        if (names[0] !== "def" || parts.length !== 4 || children(at(2)).length !== 2) break;
        return this.node(tree, "function", this.text(at(1)), [this.body(at(3))]);
    }
    return this.code(tree);
  }

  /** One target, or names with commas between them. Null for any other assignment. */
  private assignment(tree: Tree, parts: Tree[]): Node | null {
    const equals = parts.findIndex((part) => part.name === "AssignOp");
    const sides = [parts.slice(0, equals), parts.slice(equals + 1)];
    if (sides[1]?.some((part) => part.name === "AssignOp")) return null;
    const nodes = sides.map((side) => {
      const [first] = side;
      if (side.length === 1 && first) return this.expression(first);
      const last = side[side.length - 1];
      const values = side.filter((part) => part.name !== ",");
      if (!first || !last || side.length !== 2 * values.length - 1 || side.some((part) => part.name === "*")) return null;
      return { kind: "tuple", text: "", children: values.map((part) => this.expression(part)), from: first.from, to: last.to };
    });
    return nodes[0] && nodes[1] ? this.node(tree, "assign", "", nodes as Node[]) : null;
  }

  /** elif becomes an if inside else, which means the same. */
  private condition(tree: Tree, parts: Tree[]): Node {
    const [, test, body, keyword] = parts as [Tree, Tree, Tree, Tree | undefined];
    const nodes = [this.expression(test), this.body(body)];
    if (keyword?.name === "else") nodes.push(this.body(parts[4] as Tree));
    if (keyword?.name === "elif") {
      const rest = { ...this.condition(tree, parts.slice(3)), from: keyword.from };
      nodes.push({ kind: "body", text: "", children: [rest], from: keyword.from, to: tree.to });
    }
    return this.node(tree, "if", "", nodes);
  }

  expression(tree: Tree): Node {
    const parts = children(tree);
    const at = (i: number): Tree => parts[i] as Tree;
    switch (tree.name) {
      case "VariableName":
        return this.node(tree, "name", this.text(tree));
      case "Number":
        return this.node(tree, "number", this.text(tree));
      case "String":
        return this.node(tree, "string", this.text(tree));
      case "ContinuedString": {
        const values = parts.map((part) => stringValue(this.text(part)));
        if (values.includes(null)) return this.other(tree);
        return this.node(tree, "string", JSON.stringify(values.join("")));
      }
      case "FormatString":
        return this.format(tree, parts) ?? this.other(tree);
      case "Boolean":
      case "None":
        return this.node(tree, "constant", this.text(tree));
      case "ParenthesizedExpression":
        if (parts.length === 3) {
          const node = this.expression(at(1));
          return { ...node, from: tree.from, to: tree.to, inner: node.inner ?? { from: node.from, to: node.to } };
        }
        return this.other(tree);
      case "TupleExpression":
      case "ArrayExpression":
        return this.items(tree, tree.name === "TupleExpression" ? "tuple" : "list", parts.slice(1, -1));
      case "CallExpression":
        return this.items(tree, "call", children(at(1)).slice(1, -1), [this.expression(at(0))]);
      case "MemberExpression": {
        const target = this.expression(at(0));
        if (parts[1]?.name === ".") return this.node(tree, "attribute", this.text(at(2)), [target]);
        const index = parts[1]?.name === "Subscript" ? children(at(1)).slice(1, -1) : parts.slice(2, -1);
        if (index.some((part) => part.name === ":")) return this.other(tree);
        return this.items(tree, "index", index, [target]);
      }
      case "UnaryExpression":
      case "BinaryExpression":
        return this.operators(tree);
    }
    return this.other(tree);
  }

  /** An f-string as its texts and values. Null when a value has a format of its own. */
  private format(tree: Tree, parts: Tree[]): Node | null {
    const [, quote] = /^f(["'])(?!\1\1)/i.exec(this.text(tree)) ?? [];
    if (!quote) return null;
    const nodes: Node[] = [];
    const add = (from: number, to: number): boolean => {
      const source = this.source.slice(from, to);
      const text = stringValue(`${quote}${source.replace(/\{\{/g, "{").replace(/\}\}/g, "}")}${quote}`);
      if (text) nodes.push({ kind: "string", text: JSON.stringify(text), children: [], from, to });
      return text !== null;
    };
    let from = tree.from + 2;
    for (const part of parts.filter((entry) => entry.name !== "Escape")) {
      const [, value, close, ...more] = children(part);
      if (part.name !== "FormatReplacement" || !value || close?.name !== "}" || more.length > 0) return null;
      const node = this.expression(value);
      if (node.kind === "string" || !add(from, part.from)) return null;
      nodes.push(node);
      from = part.to;
    }
    return add(from, tree.to - 1) ? this.node(tree, "format", "", nodes) : null;
  }

  /** Items between commas, each a value, *value, or name=value. */
  private items(tree: Tree, kind: string, parts: Tree[], nodes: Node[] = []): Node {
    let item: Tree[] = [];
    for (const part of [...parts, null]) {
      if (part && part.name !== ",") {
        item.push(part);
        continue;
      }
      const [first, second, third] = item;
      if (item.length === 1 && first) nodes.push(this.expression(first));
      else if (item.length === 2 && first?.name === "*" && second) nodes.push(this.node(first, "star", "", [this.expression(second)]));
      else if (item.length === 3 && first && second?.name === "AssignOp" && third) {
        nodes.push(this.node(first, "keyword", this.text(first), [this.expression(third)]));
      } else if (item.length > 0) return this.other(tree);
      item = [];
    }
    return this.node(tree, kind, "", nodes);
  }

  /** The parser gives "not" the wrong precedence, so the operators are put in order here. */
  private operators(tree: Tree): Node {
    const tokens: (Node | { operator: string; from: number })[] = [];
    const flatten = (part: Tree): void => {
      if (part.name !== "UnaryExpression" && part.name !== "BinaryExpression") {
        const operator = ["ArithOp", "BitOp", "CompareOp", "and", "or", "not", "in", "is"].includes(part.name);
        tokens.push(operator ? { operator: this.text(part), from: part.from } : this.expression(part));
        return;
      }
      children(part).forEach(flatten);
    };
    flatten(tree);
    let next = 0;
    const range = (kind: string, text: string, nodes: Node[], from: number): Node => {
      return { kind, text, children: nodes, from, to: (nodes[nodes.length - 1] as Node).to };
    };
    const binary = (): [string, number] | null => {
      const [first, second] = [tokens[next], tokens[next + 1]].map((token) => token && "operator" in token && token.operator);
      if (!first) return null;
      if (first === "not" && second === "in") return ["not in", 2];
      if (first === "is" && second === "not") return ["is not", 2];
      return [first, 1];
    };
    const parse = (level: number): Node => {
      const token = tokens[next];
      let left: Node;
      next++;
      if (!token) throw new Error("Unexpected end of an expression.");
      if ("operator" in token) {
        const operand = parse(token.operator === "not" ? NOT : SIGN);
        left = range("unary", token.operator, [operand], token.from);
      } else left = token;
      let compared = false;
      for (let found = binary(); found; found = binary()) {
        const [operator, size] = found;
        const own = levelOf(operator);
        if (own < level) break;
        next += size;
        const right = parse(own === POWER ? SIGN : own + 1);
        // a < b < c compares each pair, which no block does.
        const chained = own === COMPARE && compared;
        compared = own === COMPARE;
        left = range(chained ? "chain" : "binary", operator, [left, right], left.from);
      }
      return left;
    };
    return { ...parse(0), from: tree.from, to: tree.to };
  }
}

const BRACKETS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** Start of the innermost bracket that never closes. Python would report a later line. */
function openBracket(error: Tree): number | undefined {
  for (let part = error.parent; part; part = part.parent) {
    const closing = BRACKETS[part.firstChild?.name ?? ""];
    if (closing && part.lastChild?.name !== closing) return part.from;
  }
  return undefined;
}

/** Throws PythonError when the source is not Python. */
export function parsePython(source: string): Module {
  const tree = parser.parse(source);
  const comments: Comment[] = [];
  const errors = new Set<number>();
  tree.iterate({
    enter: (node) => {
      if (node.type.isError) errors.add(lineOf(source, openBracket(node.node) ?? node.from));
      if (node.name !== "Comment") return;
      const column = columnOf(source, node.from);
      const ownLine = source.slice(node.from - column, node.from).trim() === "";
      comments.push({ from: node.from, to: node.to, column, ownLine });
    },
  });
  if (errors.size > 0) {
    throw new PythonError([...errors].map((line) => ({ path: `line ${line}`, code: "bad_python", message: "This is not valid Python." })));
  }
  return { source, body: new Builder(source).body(tree.topNode), comments };
}
