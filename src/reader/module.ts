/** The parts of a Python file: imports, shared variables, functions, and the lines that start the program. */

import { Definitions } from "../generator/types";
import { NAME, RESERVED } from "../generator/validate";
import { isText } from "./compare";
import { Comment, lineOf, Module, Node, PythonError } from "./syntax";

/** Imports that the generator writes when a program needs them. */
const IMPORTS = ["import cv2 as cv", "import racecar_core", "import racecar_utils as rc_utils"];
const CREATE = "rc = racecar_core.create_racecar()";
const REGISTER = "rc.set_start_update(start, update)";
const EVENTS = ["start", "update", "update_slow"];
const NOTHING: Node = { kind: "constant", text: "None", children: [], from: 0, to: 0 };
const LINE = /^#{3,}\s*$/;

export interface FunctionPart {
  name: string;
  body: Node;
  /** Comments directly above the function. */
  comments: Comment[];
  /** Start of the code after the function. */
  to: number;
}

export interface Layout {
  source: string;
  /** Text for the top of the file: code that has no block, and comments between functions. */
  python: string;
  /** The statements in that text. */
  code: Node[];
  variables: { name: string; value: Node; node: Node }[];
  functions: FunctionPart[];
  /** Functions given to rc.set_start_update. */
  events: string[];
  helpers: Set<string>;
  /** Comments inside functions. */
  comments: Comment[];
}

/** True when the name is in the code, in any role. */
export function mentions(node: Node, name: string): boolean {
  if (node.kind === "code" || node.kind === "other") return new RegExp(`\\b${name}\\b`).test(node.text);
  return (["name", "attribute"].includes(node.kind) && node.text === name) || node.children.some((child) => mentions(child, name));
}

class Splitter {
  private readonly source: string;
  private readonly helpers = new Set<string>();
  private readonly variables: Layout["variables"] = [];
  private readonly functions: FunctionPart[] = [];
  private readonly code: Node[] = [];
  private events: string[] = [];

  constructor(private readonly module: Module, private readonly definitions: Definitions) {
    this.source = module.source;
  }

  private text(node: { from: number; to: number }): string {
    return this.source.slice(node.from, node.to);
  }

  private fail(node: { from: number }, code = "no_block", message = "Blocks cannot show this line."): never {
    throw new PythonError([{ path: `line ${lineOf(this.source, node.from)}`, code, message }]);
  }

  split(): Layout {
    const helpers = this.findHelpers();
    const outside = (part: { from: number; to: number }): boolean => !helpers.some(([from, to]) => part.from >= from && part.to <= to);
    const statements = this.module.body.children.filter(outside);
    const create = statements.find((statement) => this.text(statement).replace(/\s+/g, " ") === CREATE);
    if (!create) this.fail({ from: 0 }, "missing_line", `Add this line: ${CREATE}`);

    const known = statements.map((statement) => IMPORTS.includes(this.text(statement)));
    let first = statements.findIndex((statement) => this.text(statement) === IMPORTS[1]);
    while (first > 0 && known[first - 1]) first--;
    const start = first < 0 ? 0 : (statements[first] as Node).from;
    const top = statements.filter((statement) => statement.from < start);
    this.code.push(...top.filter((statement) => !isText(statement)));

    const registrations: Node[] = [];
    const rest = statements.filter((statement, i) => statement.from >= start && !known[i] && statement !== create);
    const events = rest.flatMap((statement) => this.eventsOf(statement) ?? []);
    const code: Node[] = [];
    rest.forEach((statement) => {
      const [target, value] = statement.children;
      const position = statements.indexOf(statement);
      if (this.eventsOf(statement)) registrations.push(statement);
      else if (this.isGo(statement) || statement.kind === "global") return;
      else if (statement.kind === "assign" && target?.kind === "name" && value && this.isNew(target.text)) {
        this.variables.push({ name: target.text, value, node: statement });
      } else if (statement.kind === "function" && (EVENTS.includes(statement.text) ? events.includes(statement.text) : this.isNew(statement.text))) {
        const to = statements[position + 1]?.from ?? this.source.length;
        this.functions.push({ name: statement.text, body: statement.children[0] as Node, comments: [], to });
      } else code.push(statement);
    });
    this.checkRegistration(registrations, events);
    this.code.push(...code.filter((statement) => !isText(statement)));
    this.addSetInStart();
    this.checkOrder(code);
    this.functions.forEach((entry) => this.checkNames(entry));

    const inFunctions = this.functions.map((entry) => entry.body);
    const comments = this.module.comments.filter(outside);
    const loose = comments.filter((comment) => !this.isInside(comment, code) && !this.isInFunction(comment));
    const taken = new Set(loose);
    return {
      source: this.source,
      python: this.topText(start, code, loose, statements),
      code: this.code,
      variables: this.variables,
      functions: this.functions,
      events: this.events,
      helpers: this.helpers,
      comments: comments.filter((comment) => !taken.has(comment) && inFunctions.some((body) => comment.from >= body.from)),
    };
  }

  /** Support code is recognized by its exact text. Returns the places it takes. */
  private findHelpers(): [number, number][] {
    const places = new Map<string, [number, number]>();
    for (const helper of this.definitions.helpers.values()) {
      const text = `\n${helper.python.join("\n")}\n`;
      const at = this.source.indexOf(text);
      if (at >= 0) places.set(helper.name, [at + 1, at + text.length]);
    }
    const complete = (name: string): boolean =>
      places.has(name) && (this.definitions.helpers.get(name)?.requires ?? []).every(complete);
    for (const name of [...places.keys()]) if (!complete(name)) places.delete(name);
    places.forEach((_place, name) => this.helpers.add(name));
    return [...places.values()];
  }

  private isNew(name: string): boolean {
    const used = [...this.variables, ...this.functions].some((entry) => entry.name === name);
    return NAME.test(name) && !RESERVED.has(name) && !this.helpers.has(name) && !used;
  }

  /** Lines of if __name__ == "__main__", or the statement itself. */
  private mainLines(statement: Node): Node[] {
    const [test, body, otherwise] = statement.children;
    const isMain = statement.kind === "if" && test && !otherwise && /^\(?__name__ == ["']__main__["']\)?$/.test(this.text(test));
    return isMain && body ? body.children : [statement];
  }

  private isGo(statement: Node): boolean {
    return this.mainLines(statement).every((line) => this.text(line).replace(/\s/g, "") === "rc.go()");
  }

  /** The functions that a statement gives to rc.set_start_update, or null for any other statement. */
  private eventsOf(statement: Node): string[] | null {
    const lines = this.mainLines(statement);
    const [first, second] = lines.map((line) => this.text(line).replace(/\s/g, ""));
    const values = /^rc\.set_start_update\((.*?),?\)$/.exec(first ?? "")?.[1]?.split(",");
    if (!values || (lines.length > 1 && (second !== "rc.go()" || lines.length > 2))) return null;
    const names = values.map((value, i) => (value.startsWith(`${EVENTS[i]}=`) ? value.slice((EVENTS[i] as string).length + 1) : value));
    if (names[2] === "None") names.pop();
    return names.length >= 2 && names.every((name, i) => name === EVENTS[i]) ? names : null;
  }

  private checkRegistration(registrations: Node[], events: string[]): void {
    const [first, second] = registrations;
    const wrong = this.module.body.children.find((statement) => /\bset_start_update\b/.test(this.text(statement)));
    if (!first && wrong) this.fail(wrong);
    if (!first) this.fail({ from: this.source.trimEnd().length }, "missing_line", `Add this line: ${REGISTER}`);
    if (second) this.fail(second);
    if (!/\brc\s*\.\s*go\s*\(\s*\)/.test(this.source)) this.fail(first, "missing_line", "Add this line: rc.go()");
    this.events = events;
    for (const name of events) {
      if (!this.functions.some((entry) => entry.name === name)) this.fail(first, "unknown_function", `Function "${name}" is not defined.`);
    }
  }

  /**
   * Shared variables that get their first value in start() begin as None. No line can read that None,
   * so this stops at the first line that could need a variable without a value.
   */
  private addSetInStart(): void {
    const lines = this.functions.find((entry) => entry.name === "start")?.body.children ?? [];
    const declared = lines.filter((line) => line.kind === "global").flatMap((line) => line.children.map((name) => name.text));
    const isShared = (name: string): boolean => this.variables.some((entry) => entry.name === name);
    const callable = [...this.functions.map((entry) => entry.name), ...this.code.flatMap((statement) => namesIn(statement, "sets"))];
    for (const line of lines) {
      if (["global", "pass"].includes(line.kind)) continue;
      const [target, value] = line.children;
      const isAssign = line.kind === "assign" && target?.kind === "name";
      const runs = isAssign ? value : line;
      const needs = [...callable, ...declared.filter((name) => !isShared(name))];
      if (!runs || (!isAssign && line.kind !== "expression") || needs.some((name) => mentions(runs, name))) return;
      if (!isAssign || !target || !declared.includes(target.text) || !this.isNew(target.text)) continue;
      const nothing = { ...NOTHING, from: line.from, to: line.from };
      this.variables.push({ name: target.text, value: nothing, node: { ...line, children: [target, nothing] } });
    }
  }

  /** Code without a block moves to the top, so it cannot use what the blocks make. */
  private checkOrder(code: Node[]): void {
    const made = ["rc", ...this.variables.map((entry) => entry.name), ...this.functions.map((entry) => entry.name)];
    for (const statement of this.code) {
      const names = [...namesIn(statement, "sets"), ...(code.includes(statement) ? namesIn(statement, "uses") : [])];
      if (names.some((name) => made.includes(name))) this.fail(statement);
    }
    const functions = this.functions.map((entry) => entry.name);
    for (const { value } of this.variables) if (functions.some((name) => mentions(value, name))) this.fail(value);
  }

  /** The generator makes every shared variable that a function sets global. */
  private checkNames({ body }: FunctionPart): void {
    const shared = this.variables.map((entry) => entry.name);
    const declared = new Set<string>();
    const sets = new Map<string, Node>();
    const visit = (node: Node): void => {
      if (node.kind === "global") node.children.forEach((child) => declared.add(child.text));
      else namesIn(node, "sets", false).forEach((name) => sets.has(name) || sets.set(name, node));
      node.children.forEach(visit);
    };
    visit(body);
    for (const [name, node] of sets) {
      if (shared.includes(name) && !declared.has(name)) {
        this.fail(node, "local_name", `Add "global ${name}" to this function, or rename "${name}".`);
      }
      if (!shared.includes(name) && declared.has(name)) {
        this.fail(node, "unknown_variable", `Give "${name}" a value above the functions first.`);
      }
    }
  }

  private isInside(comment: Comment, statements: Node[]): boolean {
    return statements.some((statement) => comment.from >= statement.from && comment.from < this.lineEnd(statement.to));
  }

  private lineEnd(position: number): number {
    const end = this.source.indexOf("\n", position);
    return this.source[position - 1] === "\n" ? position : end < 0 ? this.source.length : end;
  }

  /** Comments of a function are indented, inside it, or directly above it. */
  private isInFunction(comment: Comment): boolean {
    return this.functions.some((entry) => {
      const last = entry.body.children[entry.body.children.length - 1];
      const inside = comment.from >= entry.body.from && comment.from < entry.to;
      return inside && (comment.column > 0 || comment.from < (last?.to ?? 0));
    });
  }

  /** Comments directly above each function go to it. Banner lines are left out. */
  private attach(loose: Comment[]): Comment[] {
    const banner = (i: number): boolean => LINE.test(this.text(loose[i] as Comment));
    const next = (i: number): boolean => {
      const [a, b] = [loose[i], loose[i + 1]];
      return a !== undefined && b !== undefined && lineOf(this.source, b.from) === lineOf(this.source, a.from) + 1;
    };
    let rest = loose.filter((_comment, i) => {
      const title = i > 0 && next(i - 1) && next(i) && banner(i - 1) && banner(i + 1);
      return !banner(i) && !title;
    });
    for (const entry of this.functions) {
      let line = lineOf(this.source, this.source.lastIndexOf("def", entry.body.from));
      for (const comment of [...rest].reverse()) {
        if (!comment.ownLine || lineOf(this.source, comment.from) !== line - 1) continue;
        entry.comments.unshift(comment);
        line--;
      }
      rest = rest.filter((comment) => !entry.comments.includes(comment));
    }
    return rest;
  }

  private topText(start: number, code: Node[], loose: Comment[], statements: Node[]): string {
    const kept = this.attach(loose);
    const removed = loose.filter((comment) => comment.from < start && !kept.includes(comment));
    let top = this.source.slice(0, start);
    for (const comment of [...removed].reverse()) top = top.slice(0, comment.from) + top.slice(comment.to + 1);
    const parts: { from: number; text: string; isComment: boolean }[] = [];
    for (const statement of code) {
      parts.push({ from: statement.from, text: this.source.slice(statement.from, this.lineEnd(statement.to)).trimEnd(), isComment: false });
    }
    for (const comment of kept.filter((entry) => entry.from >= start)) {
      const line = lineOf(this.source, comment.from);
      const owner = comment.ownLine ? undefined : this.variables.find(({ node }) => lineOf(this.source, node.to) === line);
      const text = this.text(comment).trimEnd();
      parts.push({ from: comment.from, text: owner ? text.replace(/^#\s*/, `# ${owner.name}: `) : text, isComment: true });
    }
    parts.sort((a, b) => a.from - b.from);
    let result = top.trimEnd();
    parts.forEach((part, i) => {
      const previous = parts[i - 1];
      const between = previous ? this.source.slice(previous.from, part.from) : "";
      const apart = !previous || (/\n\s*\n/.test(between.slice(previous.text.length)) && !statements.some((s) => s.from > previous.from && s.from < part.from && !code.includes(s)));
      const joined = previous && previous.isComment === part.isComment && !apart;
      const own = previous?.isComment === true && !part.isComment && !apart;
      const long = [part, previous].some((entry) => /^(@|class |def )/.test(entry?.text ?? ""));
      const space = joined || own ? "\n" : long ? "\n\n\n" : "\n\n";
      result += result === "" ? part.text : `${space}${part.text}`;
    });
    return result;
  }
}

function namesIn(node: Node, role: "sets" | "uses", deep = true): string[] {
  if (node.kind === "code") return node[role] ?? [];
  const result: string[] = [];
  const [target] = node.children;
  const isTarget = ["assign", "for", "update"].includes(node.kind) && target?.kind === "name";
  if (role === "sets" && isTarget) result.push(target.text);
  if (role === "uses" && node.kind === "name") result.push(node.text);
  if (role === "uses" && node.kind === "other") result.push(...(node.text.match(/[A-Za-z_]\w*/g) ?? []));
  if (role === "sets" && node.kind === "function") result.push(node.text);
  if (deep && node.kind !== "function") result.push(...node.children.flatMap((child) => namesIn(child, role)));
  return result;
}

export function splitModule(module: Module, definitions: Definitions): Layout {
  return new Splitter(module, definitions).split();
}
