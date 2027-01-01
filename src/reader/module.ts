/** The parts of a Python file: imports, shared variables, functions, and the lines that start the program. */

import { dedent } from "../generator/lines";
import { Definitions } from "../generator/types";
import { NAME, RESERVED } from "../generator/validate";
import { isText } from "./compare";
import { columnOf, Comment, lineOf, Module, Node, PythonError } from "./syntax";

/** Imports that the generator writes when a program needs them. */
const CORE = "import racecar_core";
const IMPORTS = ["import cv2 as cv", CORE, "import racecar_modules as modules", "import racecar_utils as rc_utils"];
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
  /** Names that those statements set. */
  names: string[];
  variables: { name: string; value: Node; node: Node }[];
  functions: FunctionPart[];
  /** Functions given to rc.set_start_update. */
  events: string[];
  helpers: Set<string>;
  /** Comments inside functions. */
  comments: Comment[];
}

/** Thrown when blocks cannot show a variable or a function, so that it stays Python. */
export class KeepPython extends Error {
  constructor(readonly keep: string, readonly place: { from: number }, readonly advice?: string) {
    super(keep);
  }
}

interface Item {
  node: Node;
  role: "header" | "variable" | "function" | "event" | "code";
  sets: string[];
  uses: string[];
  /** The statement goes to the top of the file. */
  top: boolean;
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

  constructor(private readonly module: Module, private readonly definitions: Definitions, private readonly asPython: Set<string>) {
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
    const original = this.module.body.children.filter(outside);
    const statements = original.flatMap((statement) => this.mainLines(statement));
    const create = statements.find((statement) => this.text(statement).replace(/\s+/g, " ") === CREATE);
    if (!create) this.fail({ from: 0 }, "missing_line", `Add this line: ${CREATE}`);

    const known = statements.map((statement) => IMPORTS.includes(this.text(statement)));
    let first = statements.findIndex((statement) => this.text(statement) === CORE);
    while (first > 0 && known[first - 1]) first--;
    const start = first < 0 ? 0 : (statements[first] as Node).from;

    const registrations = statements.filter((statement) => this.eventsOf(statement));
    const events = registrations.flatMap((statement) => this.eventsOf(statement) ?? []);
    this.checkRegistration(registrations, events);
    const go = statements.find((statement) => this.isGo(statement));
    const late = statements.find((statement) => go && statement.from > go.from && !isText(statement) && !this.isGo(statement));
    if (late) this.fail(late);

    const items: Item[] = [];
    statements.forEach((node, i) => {
      if (registrations.includes(node) || this.isGo(node) || node.kind === "global" || isText(node)) return;
      const [target] = node.children;
      let role: Item["role"] = "code";
      if (node === create || known[i]) role = "header";
      else if (node.from < start) role = "code";
      else if (node.kind === "assign" && target?.kind === "name" && this.isNew(target.text, items)) role = "variable";
      else if (node.kind === "function" && events.includes(node.text) && !items.some((item) => item.sets.includes(node.text))) role = "event";
      else if (node.kind === "function" && this.isNew(node.text, items)) role = "function";
      items.push({ node, role, sets: namesIn(node, "sets"), uses: namesIn(node, "uses"), top: role === "code" || node.from < start });
    });
    this.moveToTop(items);

    for (const { node, role, top } of items) {
      const [first, value] = node.children as [Node, Node];
      if (top) this.code.push(node);
      else if (role === "variable") this.variables.push({ name: first.text, value, node });
      else if (role === "function" || role === "event") {
        const to = original.find((statement) => statement.from > node.from)?.from ?? this.source.length;
        this.functions.push({ name: node.text, body: first, comments: [], to });
      }
    }
    for (const name of events) {
      if (!this.functions.some((entry) => entry.name === name)) {
        this.fail(registrations[0] as Node, "unknown_function", `Function "${name}" is not defined.`);
      }
    }
    this.addSetInStart();
    this.functions.forEach((entry) => this.checkNames(entry));

    const inFunctions = this.functions.map((entry) => entry.body);
    const comments = this.module.comments.filter(outside);
    const code = this.code.filter((statement) => statement.from >= start);
    const loose = comments.filter((comment) => !this.isInside(comment, code) && !this.isInFunction(comment));
    const taken = new Set(loose);
    return {
      source: this.source,
      python: this.topText(start, code, loose, statements),
      code: this.code,
      names: this.code.flatMap((statement) => namesIn(statement, "sets")),
      variables: this.variables,
      functions: this.functions,
      events: this.events,
      helpers: this.helpers,
      comments: comments.filter((comment) => !taken.has(comment) && inFunctions.some((body) => comment.from >= body.from)),
    };
  }

  /**
   * Code without a block goes to the top of the file. Everything that it needs there goes with it,
   * and so does every line that could give another result after it.
   */
  private moveToTop(items: Item[]): void {
    const functions = items.filter((item) => ["function", "event"].includes(item.role)).flatMap((item) => item.sets);
    const later = new Map<Item, string[]>();
    const makers = (name: string): Item[] => items.filter((item) => item.sets.includes(name));
    const all = [...new Set(items.flatMap((item) => item.sets))];
    // A function that runs needs every name in it.
    const needs = (item: Item): string[] => {
      const known = later.get(item);
      if (known) return known;
      const names = new Set(item.uses);
      if (!isDefinition(item.node)) {
        for (const name of names) {
          for (const maker of makers(name)) {
            const waits = isDefinition(maker.node) || /\blambda\b/.test(this.text(maker.node));
            if (waits) all.filter((other) => mentions(maker.node, other)).forEach((other) => names.add(other));
          }
        }
      }
      later.set(item, [...names]);
      return [...names];
    };
    const joins = (item: Item): boolean => {
      const tops = items.filter((other) => other.top);
      if (item.sets.some((name) => this.asPython.has(name))) return item.role !== "event";
      if (tops.some((other) => item.sets.some((name) => other.sets.includes(name) || needs(other).includes(name)))) return true;
      if (item.role !== "variable") return false;
      // Variables come before functions in the file.
      const value = item.node.children[1] as Node;
      if (functions.some((name) => mentions(value, name)) || [...this.helpers].some((name) => mentions(value, name))) return true;
      const runs = tops.filter((other) => other.node.from > item.node.from && !isDefinition(other.node) && other.role !== "header");
      return runs.some((other) => hasCall(value) || other.uses.some((name) => mentions(value, name)));
    };
    for (let moved = true; moved; ) {
      moved = false;
      for (const item of items) {
        if (item.top || !joins(item)) continue;
        if (item.role === "event") this.fail(items.find((other) => other.top && needs(other).some((name) => item.sets.includes(name)))?.node ?? item.node);
        item.top = moved = true;
      }
    }
    const helper = [...this.helpers].find((name) => items.some((item) => item.top && (needs(item).includes(name) || item.sets.includes(name))));
    if (helper) throw new KeepPython(helper, { from: 0 });
  }

  /** Support code is recognized by its exact text. Returns the places it takes. */
  private findHelpers(): [number, number][] {
    const places = new Map<string, [number, number]>();
    for (const helper of this.definitions.helpers.values()) {
      const text = `\n${helper.python.join("\n")}\n`;
      const at = this.source.indexOf(text);
      if (at >= 0 && !this.asPython.has(helper.name)) places.set(helper.name, [at + 1, at + text.length]);
    }
    const complete = (name: string): boolean =>
      places.has(name) && (this.definitions.helpers.get(name)?.requires ?? []).every(complete);
    for (const name of [...places.keys()]) if (!complete(name)) places.delete(name);
    places.forEach((_place, name) => this.helpers.add(name));
    return [...places.values()];
  }

  private isNew(name: string, items: Item[]): boolean {
    return NAME.test(name) && !RESERVED.has(name) && !this.helpers.has(name) && !items.some((item) => item.sets.includes(name));
  }

  /** Lines of if __name__ == "__main__" when they start the program, or the statement itself. */
  private mainLines(statement: Node): Node[] {
    const [test, body, otherwise] = statement.children;
    const isMain = statement.kind === "if" && test && !otherwise && /^\(?__name__ == ["']__main__["']\)?$/.test(this.text(test));
    return isMain && body && /\brc\s*\.\s*(set_start_update|go)\b/.test(this.text(body)) ? body.children : [statement];
  }

  private isGo(statement: Node): boolean {
    return this.text(statement).replace(/\s/g, "") === "rc.go()";
  }

  /** The functions that a statement gives to rc.set_start_update, or null for any other statement. */
  private eventsOf(statement: Node): string[] | null {
    const values = /^rc\.set_start_update\((.*?),?\)$/.exec(this.text(statement).replace(/\s/g, ""))?.[1]?.split(",");
    if (!values) return null;
    const names = values.map((value, i) => (value.startsWith(`${EVENTS[i]}=`) ? value.slice((EVENTS[i] as string).length + 1) : value));
    if (names[2] === "None") names.pop();
    return names.length >= 2 && names.every((name, i) => name === EVENTS[i]) ? names : null;
  }

  private checkRegistration(registrations: Node[], events: string[]): void {
    const [first, second] = registrations;
    const lines = this.module.body.children.flatMap((statement) => this.mainLines(statement));
    const wrong = lines.find((statement) => /\bset_start_update\b/.test(this.text(statement)));
    if (!first && wrong) this.fail(wrong);
    if (!first) this.fail({ from: this.source.trimEnd().length }, "missing_line", `Add this line: ${REGISTER}`);
    if (second) this.fail(second);
    if (!/\brc\s*\.\s*go\s*\(\s*\)/.test(this.source)) this.fail(first, "missing_line", "Add this line: rc.go()");
    this.events = events;
  }

  /**
   * Shared variables that get their first value in start() begin as None. No line can read that None,
   * so this stops at the first line that could need a variable without a value.
   */
  private addSetInStart(): void {
    const lines = this.functions.find((entry) => entry.name === "start")?.body.children ?? [];
    const declared = lines.filter((line) => line.kind === "global").flatMap((line) => line.children.map((name) => name.text));
    const isShared = (name: string): boolean => this.variables.some((entry) => entry.name === name);
    const taken = this.code.flatMap((statement) => namesIn(statement, "sets"));
    const isNew = (name: string): boolean => this.isNew(name, []) && ![...taken, ...this.functions.map((entry) => entry.name)].includes(name);
    const callable = [...this.functions.map((entry) => entry.name), ...taken];
    for (const line of lines) {
      if (["global", "pass"].includes(line.kind)) continue;
      const [target, value] = line.children;
      const isAssign = line.kind === "assign" && target?.kind === "name";
      const runs = isAssign ? value : line;
      const needs = [...callable, ...declared.filter((name) => !isShared(name))];
      if (!runs || (!isAssign && line.kind !== "expression") || needs.some((name) => mentions(runs, name))) return;
      if (!isAssign || !target || !declared.includes(target.text) || isShared(target.text) || !isNew(target.text)) continue;
      if (this.asPython.has(target.text)) continue;
      const nothing = { ...NOTHING, from: line.from, to: line.from };
      this.variables.push({ name: target.text, value: nothing, node: { ...line, children: [target, nothing] } });
    }
  }

  /** The generator makes every shared variable that a function sets global, so a local variable cannot have that name. */
  private checkNames({ body }: FunctionPart): void {
    const { declared, sets } = setNames(body);
    for (const { name } of this.variables) {
      const node = sets.get(name);
      if (node && !declared.has(name)) {
        throw new KeepPython(name, node, `Add "global ${name}" to this function, or rename "${name}".`);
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
      const text = this.source.slice(statement.from, this.lineEnd(statement.to)).trimEnd();
      parts.push({ from: statement.from, text: dedent(text, columnOf(this.source, statement.from)), isComment: false });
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
      const long = [part, previous].some((entry) => /^(@|class |def )/.test(entry?.text ?? ""));
      const joined = previous && previous.isComment === part.isComment && !apart && !long;
      const own = previous?.isComment === true && !part.isComment && !apart;
      const space = joined || own ? "\n" : long ? "\n\n\n" : "\n\n";
      result += result === "" ? part.text : `${space}${part.text}`;
    });
    return result;
  }
}

/** The names in a target such as x, (x, y), or [x, y]. */
export function targetNames(target: Node): string[] {
  if (target.kind === "name") return [target.text];
  return ["tuple", "list"].includes(target.kind) ? target.children.flatMap(targetNames) : [];
}

function namesIn(node: Node, role: "sets" | "uses", deep = true): string[] {
  if (node.kind === "code" || node.kind === "other") return node[role] ?? [];
  const result: string[] = [];
  const [target] = node.children;
  const isTarget = ["assign", "for", "update"].includes(node.kind);
  if (role === "sets" && isTarget && target) result.push(...targetNames(target));
  if (role === "uses" && node.kind === "name") result.push(node.text);
  if (role === "sets" && node.kind === "function") result.push(node.text);
  if (deep && node.kind !== "function") result.push(...node.children.flatMap((child) => namesIn(child, role)));
  return result;
}

/** Definitions and imports run nothing that another line can notice. */
function isDefinition(node: Node): boolean {
  return node.kind === "function" || (node.kind === "code" && /^(async\s+def|def|class|import|from)\b/.test(node.text));
}

/** Lines that every program has. */
export function isHeader(source: string): boolean {
  return [...IMPORTS, CREATE].includes(source);
}

function hasCall(node: Node): boolean {
  return node.kind === "call" || (node.kind === "other" && node.text.includes("(")) || node.children.some(hasCall);
}

/** Names that a function declares global, and the first statement that sets each name. */
function setNames(body: Node): { declared: Set<string>; sets: Map<string, Node> } {
  const declared = new Set<string>();
  const sets = new Map<string, Node>();
  const visit = (node: Node): void => {
    if (node.kind === "global") node.children.forEach((child) => declared.add(child.text));
    else namesIn(node, "sets", false).forEach((name) => sets.has(name) || sets.set(name, node));
    node.children.forEach(visit);
  };
  visit(body);
  return { declared, sets };
}

/** Names outside a function that the function sets. */
export function setsOutside(body: Node): string[] {
  const { declared, sets } = setNames(body);
  return [...sets.keys()].filter((name) => declared.has(name)).sort();
}

/** asPython holds names of variables, functions, and support code that stay Python. */
export function splitModule(module: Module, definitions: Definitions, asPython = new Set<string>()): Layout {
  return new Splitter(module, definitions, asPython).split();
}
