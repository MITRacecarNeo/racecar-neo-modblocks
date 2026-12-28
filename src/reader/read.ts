import { generate, ProgramError } from "../generator/generate";
import { Block, BlockDefinition, Definitions, FunctionStack, InputDefinition, InputValue, Program, Variable } from "../generator/types";
import { isWhole, RESERVED } from "../generator/validate";
import { difference, isText } from "./compare";
import { EMPTY_SLOT, literal, stringValue } from "./literal";
import { Layout, mentions, splitModule } from "./module";
import { buildPatterns, keyOf, matches, Pattern, Patterns, Slots } from "./patterns";
import { columnOf, Comment, dedent, lineOf, Node, parsePython, PythonError } from "./syntax";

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

class Reader {
  private readonly patterns: Patterns;
  private readonly source: string;
  private readonly helpers: Set<string>;
  /** Functions that a block can run. */
  private readonly functions = new Set<string>();
  private readonly globals = new Set<string>();
  private readonly comments: Set<Comment>;
  /** Names that the code being read can use. */
  private names = new Set<string>();

  constructor(private readonly layout: Layout, private readonly definitions: Definitions, private readonly library: string) {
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
      if (!found) throw problem(this.source, value);
      variables.push({ name, value: found.value });
      this.globals.add(name);
      this.names.add(name);
    }
    const stacks = new Map(this.layout.functions.map(({ name, body, to, comments }) => [name, this.stack(body, to, comments)]));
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

  private stack(body: Node, to: number, comments: Comment[]): Block[] {
    this.names = new Set(this.globals);
    const add = (node: Node): void => {
      const [target] = node.children;
      if ((node.kind === "assign" || node.kind === "for") && target?.kind === "name") this.names.add(target.text);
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
    if (["pass", "global"].includes(statement.kind) || isText(statement)) return null;
    let best: { block: Block; cost: number; pattern: Pattern } | undefined;
    for (const pattern of this.candidates(this.patterns.statements, statement)) {
      const found = this.fill(pattern, statement);
      if (found && (!best || found.cost < best.cost)) best = { ...found, pattern };
    }
    if (!best) {
      // The code keeps the comments inside it.
      for (const comment of this.comments) if (comment.from > statement.from && comment.from < statement.to) this.comments.delete(comment);
      return { block: "python.code", inputs: { code: dedent(this.text(statement), columnOf(this.source, statement.from)).trimEnd() } };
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
    const inputs: Record<string, InputValue> = {};
    let cost = BLOCK_COST + slots.size;
    // Three names in parentheses are rarely a color.
    if (definition.returns === "color" && !asColor && [...slots.values()].some((slot) => Array.isArray(slot) || slot.kind !== "number")) return null;
    for (const [name, input] of Object.entries(definition.inputs)) {
      if (input.type === "choice") {
        inputs[name] = choices[name] ?? null;
        continue;
      }
      const found = this.input(slots.get(name), input);
      if (!found) return null;
      inputs[name] = found.value;
      cost += found.cost;
    }
    return { block: { block: definition.id, ...(Object.keys(inputs).length > 0 ? { inputs } : {}) }, cost, slots };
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

  private list(items: Node[]): Found | null {
    let cost = 0;
    const value: InputValue[] = [];
    for (const item of items) {
      const found = this.input(item, { type: "any" });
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
      const found = this.list(code.children);
      if (found) return found;
    }
    let best: Found | null = null;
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
    if (!text.includes("\n") && (!best || cost < best.cost)) return { value: { block: "python.expression", inputs: { code: text } }, cost };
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
    if (typeof value !== "number") return true;
    if (input.integer && !Number.isInteger(value)) return false;
    return value >= (input.min ?? -Infinity) && value <= (input.max ?? Infinity);
  }
}

function problem(source: string, node: { from: number }, code = "no_block", message = "Blocks cannot show this line."): PythonError {
  return new PythonError([{ path: `line ${lineOf(source, node.from)}`, code, message }]);
}

/** Throws at the first place where the two programs do not mean the same. */
function compare(before: Layout, after: Layout): void {
  const check = (mine: Node | undefined, other: Node | undefined): void => {
    if (!mine && !other) return;
    const found = mine ? difference(mine, other) : { from: 0 };
    if (found) throw problem(before.source, found);
  };
  const each = (mine: Node[], others: Node[]): void => {
    for (let i = 0; i < Math.max(mine.length, others.length); i++) check(mine[i], others[i]);
  };
  each(before.code, after.code);
  each(before.variables.map((entry) => entry.node), after.variables.map((entry) => entry.node));
  const names = new Set([...before.functions, ...after.functions].map((entry) => entry.name));
  for (const name of names) {
    const [mine, other] = [before, after].map((layout) => layout.functions.find((entry) => entry.name === name)?.body);
    check(mine, other);
  }
  if (before.events.join() !== after.events.join()) throw problem(before.source, { from: 0 });
}

/** Turns Python into a saved program. Throws PythonError when the blocks would not mean the same. */
export function readPython(source: string, definitions: Definitions, library: string): Program {
  const text = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/^\t+/gm, (tabs) => "    ".repeat(tabs.length));
  const before = splitModule(parsePython(text), definitions);
  const program = new Reader(before, definitions, library).program();
  let result: string;
  try {
    result = generate(program, definitions, { allowEmpty: true });
  } catch (error) {
    if (!(error instanceof ProgramError)) throw error;
    throw new PythonError(error.problems);
  }
  compare(before, splitModule(parsePython(result), definitions));
  return program;
}
