import { generate, ProgramError } from "../generator/generate";
import { dedent, tabsToSpaces } from "../generator/lines";
import { Block, BlockDefinition, Definitions, FunctionStack, InputDefinition, InputValue, Problem, Program, ValueType, Variable } from "../generator/types";
import { HEX_COLOR, isWhole, mayStayEmpty, RESERVED } from "../generator/validate";
import { difference, isText, plain, Settings } from "./compare";
import { EMPTY_SLOT, literal, stringValue } from "./literal";
import { isHeader, KeepPython, Layout, mentions, setsOutside, splitModule, targetNames } from "./module";
import { buildPatterns, keyOf, matches, Pattern, Patterns, Slots } from "./patterns";
import { columnOf, Comment, lineOf, Module, Node, parsePython, PythonError } from "./syntax";

/** Python code in a block costs more than any number of other blocks. */
const CODE_COST = 1000;
const BLOCK_COST = 10;

interface Found {
  value: InputValue;
  cost: number;
}

function commentText(source: string): string {
  return source.slice(1).replace(/^ /, "").trimEnd();
}

/** Code that has no block. */
export interface KeptCode {
  line: number;
  lastLine: number;
  /** The first line of the code. */
  text: string;
  /** Location in the saved program: "python", or a block. */
  path: string;
}

/** "line 6: import math", with the lines of the Python file. */
export function describe({ line, lastLine, text }: KeptCode): string {
  return `${lastLine > line ? `lines ${line}-${lastLine}` : `line ${line}`}: ${text}`;
}

export interface Conversion {
  program: Program;
  kept: KeptCode[];
  /** Advice about lines that a student may have meant in another way. */
  advice: Problem[];
}

class Reader {
  readonly patterns: Patterns;
  private readonly source: string;
  private readonly helpers: Set<string>;
  /** Functions that a block can run. */
  private readonly functions = new Set<string>();
  private readonly globals = new Set<string>();
  private readonly comments: Set<Comment>;
  /** The statements or values in each block that holds code. */
  private readonly places = new Map<Block, Node[]>();
  /** Names that the code being read can use. */
  private names = new Set<string>();

  constructor(private readonly layout: Layout, private readonly definitions: Definitions, private readonly library: string, private readonly asPython: Set<string>) {
    this.patterns = buildPatterns(definitions);
    this.source = layout.source;
    this.helpers = layout.helpers;
    this.comments = new Set(layout.comments);
    for (const { name } of layout.functions) if (!layout.events.includes(name) && !this.runsItself(name)) this.functions.add(name);
  }

  private text(node: { from: number; to: number }): string {
    return this.source.slice(node.from, node.to);
  }

  /** A block cannot run such a function, so its calls stay code. */
  private runsItself(name: string): boolean {
    const seen = new Set<string>();
    const visit = (from: string): boolean => {
      const body = this.layout.functions.find((entry) => entry.name === from)?.body;
      if (!body || seen.has(from)) return false;
      seen.add(from);
      return this.layout.functions.some((entry) => mentions(body, entry.name) && (entry.name === name || visit(entry.name)));
    };
    return visit(name);
  }

  program(): Program {
    const variables: Variable[] = [];
    for (const { name, value } of this.layout.variables) {
      const found = this.value(value, { type: "any" });
      if (!found) throw new KeepPython(name, value);
      variables.push({ name, value: found.value });
      this.globals.add(name);
      this.names.add(name);
    }
    const stacks = new Map(this.layout.functions.map(({ name, body, to, comments }) => [name, this.stack(this.asPython.has(name) ? this.whole(body) : body, to, comments)]));
    const slow = stacks.get("update_slow");
    const { python, events } = this.layout;
    const functions: FunctionStack[] = [...stacks].filter(([name]) => !events.includes(name)).map(([name, body]) => ({ name, body }));
    return {
      format: "racecar-neo-modblocks",
      version: 1,
      library: this.library,
      ...(python ? { python } : {}),
      variables,
      program: {
        start: stacks.get("start") ?? [],
        update: stacks.get("update") ?? [],
        ...(slow ? { update_slow: slow } : {}),
        functions,
      },
    };
  }

  /** The body as one statement of code. */
  private whole(body: Node): Node {
    const [first, last] = [body.children[0], body.children[body.children.length - 1]] as [Node, Node];
    const code: Node = { kind: "code", text: "", children: [], from: first.from, to: last.to };
    return { ...body, children: [code] };
  }

  /** The code that is left in a finished program. */
  kept(program: Program): KeptCode[] {
    const found = this.layout.code.filter((node) => !isHeader(this.text(node))).map((node) => ({ node, path: "python" }));
    const visit = (value: unknown, path: string): void => {
      if (typeof value !== "object" || value === null) return;
      for (const node of this.places.get(value as Block) ?? []) found.push({ node, path });
      for (const [key, item] of Object.entries(value)) visit(item, Array.isArray(value) ? `${path}[${key}]` : `${path}${path && "."}${key}`);
    };
    visit(program, "");
    return found
      .sort((a, b) => a.node.from - b.node.from)
      .map(({ node, path }) => {
        const [line, lastLine] = [lineOf(this.source, node.from), lineOf(this.source, this.source.slice(0, node.to).trimEnd().length)];
        return { line, lastLine, text: (this.text(node).split("\n")[0] as string).trimEnd(), path };
      });
  }

  private code(text: string, node: Node, block = "python.code"): Block {
    const result = { block, inputs: { code: text } };
    this.places.set(result, [node]);
    return result;
  }

  private stack(body: Node, to: number, comments: Comment[]): Block[] {
    this.names = new Set([...this.globals, ...this.layout.names]);
    const add = (node: Node): void => {
      const [target] = node.children;
      if ((node.kind === "assign" || node.kind === "for") && target) targetNames(target).forEach((name) => this.names.add(name));
      if (node.kind === "code") node.sets?.forEach((name) => this.names.add(name));
      node.children.forEach(add);
    };
    add(body);
    const blocks = this.blocks(body, to);
    const [first] = blocks;
    const lines = comments.map((comment) => commentText(this.text(comment)));
    if (lines.length === 0) return blocks;
    if (first?.block !== "python.comment") return [{ block: "python.comment", inputs: { text: lines.join("\n") } }, ...blocks];
    first.inputs = { text: [...lines, first.inputs?.text as string].join("\n") };
    return blocks;
  }

  /** to is where the code after this stack starts; comments before it can belong to the stack. */
  private blocks(body: Node, to: number, from = body.from): Block[] {
    const statements = body.children;
    const [first] = statements;
    const last = statements[statements.length - 1];
    if (!first || !last) return [];
    const column = columnOf(this.source, first.from);
    // Inner stacks take their comments first.
    const converted = statements.map((statement, i) => this.statement(statement, statements[i + 1]?.from ?? to));

    const before = statements.map((): string[] => []);
    const after: string[] = [];
    const lineEnd = `${this.source}\n`.indexOf("\n", last.to);
    for (const comment of this.comments) {
      if (comment.from < from || comment.from >= to) continue;
      // An elif has the column of the code around it, so a comment below it belongs to that code.
      const outside = comment.column < column || this.source.startsWith("elif", first.from);
      if (comment.ownLine ? outside && comment.from > last.to : comment.from > lineEnd) continue;
      this.comments.delete(comment);
      const sameLine = (statement: Node): boolean => !comment.ownLine && lineOf(this.source, statement.to) === lineOf(this.source, comment.from);
      const at = statements.findIndex((statement) => comment.from < statement.to || sameLine(statement));
      (before[at] ?? after).push(commentText(this.text(comment)));
    }

    const result: Block[] = [];
    let open = false;
    const comment = (lines: string[]): void => {
      if (lines.length === 0) return;
      const previous = result[result.length - 1];
      if (open && previous) previous.inputs = { text: [previous.inputs?.text as string, ...lines].join("\n") };
      else result.push({ block: "python.comment", inputs: { text: lines.join("\n") } });
      open = true;
    };
    converted.forEach((block, i) => {
      comment(before[i] ?? []);
      const statement = statements[i] as Node;
      if (isText(statement)) comment(this.docstring(statement));
      if (!block) return;
      const previous = result[result.length - 1];
      if (block.block === "python.code" && previous?.block === "python.code") {
        previous.inputs = { code: `${previous.inputs?.code as string}\n${block.inputs?.code as string}` };
        this.places.get(previous)?.push(...(this.places.get(block) ?? []));
      } else result.push(block);
      open = false;
    });
    comment(after);
    return result;
  }

  private docstring(statement: Node): string[] {
    const source = this.text(statement).trim();
    const text = stringValue(source) ?? source.replace(/^[a-z]*("""|''')/i, "").replace(/("""|''')$/, "");
    const lines = text.split("\n").map((line) => line.trim());
    while (lines[0] === "") lines.shift();
    while (lines[lines.length - 1] === "") lines.pop();
    return lines;
  }

  /** Null for a statement that needs no block. */
  private statement(statement: Node, to: number): Block | null {
    if (statement.kind === "pass" || isText(statement)) return null;
    if (statement.kind === "global") {
      // The generator writes this line for shared variables.
      const names = statement.children.map((name) => name.text).filter((name) => !this.globals.has(name));
      return names.length > 0 ? this.code(`global ${names.join(", ")}`, statement) : null;
    }
    let best: { block: Block; cost: number; pattern: Pattern } | undefined;
    for (const pattern of this.candidates(this.patterns.statements, statement)) {
      const found = this.fill(pattern, statement);
      if (found && (!best || found.cost < best.cost)) best = { ...found, pattern };
    }
    if (!best) {
      // The code keeps the comments inside it.
      for (const comment of this.comments) if (comment.from > statement.from && comment.from < statement.to) this.comments.delete(comment);
      return this.code(dedent(this.text(statement), columnOf(this.source, statement.from)).trimEnd(), statement);
    }
    const stacks = statement.children.filter((child) => child.kind === "body");
    if (stacks.length > 0) {
      const bodies = best.pattern.definition.bodies ?? [];
      best.block.bodies = Object.fromEntries(
        stacks.map((stack, i) => {
          // A comment above else goes into its stack.
          const above = stacks[i - 1]?.children.slice(-1)[0]?.to;
          return [bodies[i]?.name ?? "", this.blocks(stack, this.clause(stacks[i + 1]) ?? to, above)];
        })
      );
    }
    return best.block;
  }

  /** Start of the line with else or elif. */
  private clause(next: Node | undefined): number | undefined {
    if (!next) return undefined;
    return this.source.lastIndexOf("\n", next.from - 1) + 1;
  }

  private fill(pattern: Pattern, code: Node, asColor = false): { block: Block; cost: number; slots: Slots } | null {
    const { definition, choices } = pattern;
    if (definition.helpers?.some((name) => !this.helpers.has(name))) return null;
    const slots: Slots = new Map();
    if (!matches(pattern.tree, code, definition, slots)) return null;
    // The block goes through a copy, which differs when the loop changes the list.
    const [, items, body] = code.children;
    if (code.kind === "for" && definition.id === "lists.for_each" && items && body) {
      const copy = items.kind === "call" && items.children[0]?.text === "list";
      const names = this.text(items).match(/[A-Za-z_]\w*/g) ?? [];
      const calls = [...this.layout.functions].some(({ name }) => mentions(body, name));
      if (!copy && (names.some((name) => mentions(body, name)) || (calls && names.some((name) => this.globals.has(name))))) return null;
    }
    // The block reads the value of a pair more than once.
    const pair = Object.keys(definition.inputs).find((name) => definition.inputs[name]?.pair);
    const last = code.children[code.children.length - 1];
    if (pair && last?.kind !== "star" && plain(slots.get(pair) as Node) === null) return null;
    const inputs: Record<string, InputValue> = {};
    let cost = BLOCK_COST + slots.size;
    // Three names in parentheses are rarely a color.
    if (definition.returns === "color" && !asColor && [...slots.values()].some((slot) => Array.isArray(slot) || slot.kind !== "number")) return null;
    for (const [name, input] of Object.entries(definition.inputs)) {
      if (name in pattern.fixed) {
        inputs[name] = pattern.fixed[name] as InputValue;
        continue;
      }
      const setting = input.keyword || input.trailing ? slots.get(name) : undefined;
      if (input.keyword && !setting) {
        inputs[name] = input.default as InputValue;
        continue;
      }
      if (setting && !Array.isArray(setting) && mayStayEmpty(input) && setting.kind === "constant" && setting.text === "None") {
        inputs[name] = null;
        continue;
      }
      if (input.keyword && input.type === "choice") {
        const option = this.option(definition, name, setting as Node);
        if (option === undefined) return null;
        inputs[name] = option;
        continue;
      }
      if (input.type === "choice") {
        inputs[name] = choices[name] ?? null;
        continue;
      }
      const found = this.input(slots.get(name), input);
      if (!found) return null;
      inputs[name] = found.value;
      cost += found.cost;
    }
    // The block leaves out a last item with its default.
    const given = Object.keys(definition.inputs).filter((name) => definition.inputs[name]?.trailing && !(name in pattern.fixed)).pop();
    if (given && JSON.stringify(inputs[given]) === JSON.stringify(definition.inputs[given]?.default)) return null;
    return { block: { block: definition.id, ...(Object.keys(inputs).length > 0 ? { inputs } : {}) }, cost, slots };
  }

  /** The option that code stands for, null for an empty slot, or undefined for other code. */
  private option(definition: BlockDefinition, name: string, code: Node): string | null | undefined {
    if (code.kind === "name" && code.text === EMPTY_SLOT) return null;
    return this.patterns.options.get(`${definition.id} ${name}`)?.find(([, option]) => !difference(option, code))?.[0];
  }

  private input(code: Node | Node[] | undefined, input: InputDefinition): Found | null {
    if (code === undefined) return null;
    if (Array.isArray(code)) {
      const [first] = code;
      if (code.length === 1 && first?.kind === "star") return this.value(first.children[0] as Node, input);
      return this.list(code);
    }
    if (code.kind === "star" || code.kind === "keyword") return null;
    if (input.type === "variable" || input.type === "function") {
      if (code.kind !== "name") return null;
      if (code.text === EMPTY_SLOT) return { value: null, cost: 0 };
      const known = input.type === "function" ? this.functions.has(code.text) : this.names.has(code.text) && !RESERVED.has(code.text);
      return known ? { value: code.text, cost: 0 } : null;
    }
    return this.value(code, input);
  }

  private list(items: Node[], type: ValueType = "any"): Found | null {
    let cost = 0;
    const value: InputValue[] = [];
    for (const item of items) {
      const found = this.input(item, { type });
      if (!found) return null;
      value.push(found.value);
      cost += found.cost;
    }
    return { value, cost };
  }

  /** The cheapest way to give a slot this code. */
  private value(code: Node, input: InputDefinition): Found | null {
    const fraction = input.integer && code.kind === "number" && !/^[0-9]+$/.test(code.text);
    const value = code.kind === "list" || fraction ? undefined : literal(code);
    if (value !== undefined && this.accepts(value, input)) return { value, cost: 0 };
    if (code.kind === "list" && (input.type === "list" || input.type === "any")) {
      const found = this.list(code.children, input.items);
      if (found) return found;
    }
    let best: Found | null = null;
    if (code.kind === "format" && ["text", "any"].includes(input.type)) {
      const parts = this.list(code.children);
      if (parts) return { value: { block: "text.join", inputs: { parts: parts.value } }, cost: parts.cost + BLOCK_COST };
    }
    for (const pattern of this.candidates(this.patterns.values, code)) {
      if (!this.fits(pattern.definition, input)) continue;
      const found = this.fill(pattern, code, input.type === "color");
      if (!found || (best && found.cost >= best.cost)) continue;
      if (input.integer && !isWhole(found.block, this.definitions)) continue;
      best = { value: found.block, cost: found.cost };
    }
    const lines = this.text(code.inner ?? code);
    // Comments and long strings do not fit on one line.
    const joins = !/#|"""|'''|\\\n/.test(lines);
    const text = joins ? lines.replace(/\s*\n\s*/g, " ") : lines;
    const cost = CODE_COST + text.length;
    if (!text.includes("\n") && (!best || cost < best.cost)) return { value: this.code(text, code, "python.expression"), cost };
    return best;
  }

  /** Also patterns that start with a slot, or are one, because a slot matches any code. */
  private candidates(patterns: Map<string, Pattern[]>, code: Node): Pattern[] {
    return [...new Set([keyOf(code), `${code.kind} `, "name "])].flatMap((key) => patterns.get(key) ?? []);
  }

  private fits(definition: BlockDefinition, input: InputDefinition): boolean {
    return input.type === "any" || definition.returns === "any" || definition.returns === input.type;
  }

  private accepts(value: InputValue, input: InputDefinition): boolean {
    if (value === null) return true;
    const type = typeof value === "string" ? "text" : typeof value;
    if (input.type !== "any" && input.type !== type) return false;
    if (input.hex && !HEX_COLOR.test(String(value))) return false;
    if (typeof value !== "number") return true;
    if (input.integer && !Number.isInteger(value)) return false;
    return value >= (input.min ?? -Infinity) && value <= (input.max ?? Infinity);
  }
}

function problem(source: string, node: { from: number }, code = "no_block", message = "Blocks cannot show this line."): PythonError {
  return new PythonError([{ path: `line ${lineOf(source, node.from)}`, code, message }]);
}

/** Throws at the first place where the two programs do not mean the same. */
function compare(before: Layout, after: Layout, settings: Settings): void {
  const find = (mine: Node | undefined, other: Node | undefined): { from: number } | null => {
    if (!mine) return other ? { from: 0 } : null;
    return difference(mine, other, settings);
  };
  for (let i = 0; i < Math.max(before.code.length, after.code.length); i++) {
    const found = find(before.code[i], after.code[i]);
    if (found) throw problem(before.source, found);
  }
  for (let i = 0; i < Math.max(before.variables.length, after.variables.length); i++) {
    const [mine, other] = [before.variables[i], after.variables[i]];
    const found = find(mine?.node, other?.node);
    if (found) throw new KeepPython((mine ?? other)?.name ?? "", found);
  }
  const names = new Set([...before.functions, ...after.functions].map((entry) => entry.name));
  for (const name of names) {
    const [mine, other] = [before, after].map((layout) => layout.functions.find((entry) => entry.name === name)?.body);
    const found = find(mine, other);
    if (found) throw new KeepPython(name, found);
    if (mine && other && setsOutside(mine).join() !== setsOutside(other).join()) throw new KeepPython(name, mine);
  }
  if (before.events.join() !== after.events.join()) throw problem(before.source, { from: 0 });
}

/** The variable or function that a problem of a saved program is in. */
function owner(program: Program, path: string): string | undefined {
  const [, list, index] = /^(?:program\.)?(variables|functions)\[(\d+)\]/.exec(path) ?? [];
  if (list === "variables") return program.variables[Number(index)]?.name;
  if (list === "functions") return program.program.functions[Number(index)]?.name;
  return /^program\.(start|update_slow|update)\b/.exec(path)?.[1];
}

function convert(module: Module, definitions: Definitions, library: string, asPython: Set<string>): Omit<Conversion, "advice"> {
  const before = splitModule(module, definitions, asPython);
  const reader = new Reader(before, definitions, library, asPython);
  const program = reader.program();
  let result: string;
  try {
    result = generate(program, definitions, { allowEmpty: true });
  } catch (error) {
    if (!(error instanceof ProgramError)) throw error;
    const name = owner(program, error.problems[0]?.path ?? "");
    if (name === undefined || asPython.has(name)) throw new PythonError(error.problems);
    throw new KeepPython(name, { from: 0 });
  }
  compare(before, splitModule(parsePython(result), definitions, asPython), reader.patterns.settings);
  return { program, kept: reader.kept(program) };
}

/** Turns Python into a saved program. Throws PythonError when the blocks would not mean the same. */
export function readPython(source: string, definitions: Definitions, library: string): Conversion {
  const text = tabsToSpaces(source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  const module = parsePython(text);
  const asPython = new Set<string>();
  const advice: Problem[] = [];
  for (;;) {
    try {
      return { ...convert(module, definitions, library, asPython), advice };
    } catch (error) {
      if (!(error instanceof KeepPython)) throw error;
      if (asPython.has(error.keep)) throw problem(text, error.place);
      asPython.add(error.keep);
      if (error.advice) advice.push(...problem(text, error.place, "local_name", error.advice).problems);
    }
  }
}
