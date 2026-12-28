/** Python source to a small syntax tree. Code without a place in it becomes an "other" node. */

import { parser } from "@lezer/python";

import { Problem } from "../generator/types";

/** children of a statement with stacks end with its "body" nodes. */
export interface Node {
  kind: string;
  /** A name, an operator, or the source of a literal or an "other" node. */
  text: string;
  children: Node[];
  from: number;
  to: number;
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

class Builder {
  constructor(private readonly source: string) {}

  private text(tree: Tree): string {
    return this.source.slice(tree.from, tree.to);
  }

  private node(tree: Tree, kind: string, text = "", nodes: Node[] = []): Node {
    return { kind, text, children: nodes, from: tree.from, to: tree.to };
  }

  private other(tree: Tree): Node {
    return this.node(tree, "other", this.text(tree));
  }

  body(tree: Tree): Node {
    const statements = children(tree).filter((child) => ![":", ";"].includes(child.name));
    return this.node(tree, "body", "", statements.map((child) => this.statement(child)));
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
        if (parts.length !== 3) break;
        return this.node(tree, "assign", "", [this.expression(at(0)), this.expression(at(2))]);
      case "UpdateStatement":
        if (parts.length !== 3) break;
        return this.node(tree, "update", this.text(at(1)), [this.expression(at(0)), this.expression(at(2))]);
      case "IfStatement":
        return this.condition(tree, parts);
      case "ForStatement":
        if (names.join(" ").includes("else") || parts.length !== 5 || names[2] !== "in") break;
        return this.node(tree, "for", "", [this.expression(at(1)), this.expression(at(3)), this.body(at(4))]);
      case "FunctionDefinition":
        if (names[0] !== "def" || parts.length !== 4 || children(at(2)).length !== 2) break;
        return this.node(tree, "function", this.text(at(1)), [this.body(at(3))]);
    }
    return this.other(tree);
  }

  /** elif becomes an if inside else, which means the same. */
  private condition(tree: Tree, parts: Tree[]): Node {
    const [, test, body, keyword] = parts as [Tree, Tree, Tree, Tree | undefined];
    const nodes = [this.expression(test), this.body(body)];
    if (keyword?.name === "else") nodes.push(this.body(parts[4] as Tree));
    if (keyword?.name === "elif") {
      const rest = { ...this.condition(tree, parts.slice(3)), from: keyword.from };
      nodes.push({ kind: "body", text: "elif", children: [rest], from: keyword.from, to: tree.to });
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
      case "Boolean":
      case "None":
        return this.node(tree, "constant", this.text(tree));
      case "ParenthesizedExpression":
        return parts.length === 3 ? { ...this.expression(at(1)), from: tree.from, to: tree.to } : this.other(tree);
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
