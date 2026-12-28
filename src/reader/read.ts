import { generate, ProgramError } from "../generator/generate";
import { Block, BlockDefinition, Definitions, FunctionStack, InputDefinition, InputValue, Problem, Program, Variable } from "../generator/types";
import { isWhole, NAME, RESERVED } from "../generator/validate";
import { buildPatterns, keyOf, matches, Pattern, Patterns, Slots } from "./patterns";
import { columnOf, Comment, Module, Node, parsePython, PythonError } from "./syntax";

const EMPTY_SLOT = "_____";
/** Python code in a block costs more than any number of other blocks. */
const CODE_COST = 1000;
const BLOCK_COST = 10;
/** Imports that the generator writes, in its order. */
const IMPORTS = ["import cv2 as cv", "import racecar_core", "import racecar_utils as rc_utils"];
const CREATE = "rc = racecar_core.create_racecar()";
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "\\": "\\", '"': '"', "'": "'" };

interface Found {
  value: InputValue;
  cost: number;
}

/** The value of a plain string literal, or null for any other kind of string. */
function stringValue(source: string): string | null {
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

function literal(node: Node): InputValue | undefined {
  if (node.kind === "number" && /^[0-9.]+(e[+-]?[0-9]+)?$/i.test(node.text)) return Number(node.text);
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

class Reader {
  private readonly patterns: Patterns;
  private readonly source: string;
  private readonly helpers = new Set<string>();
  private readonly functions = new Set<string>();
  private readonly globals = new Set<string>();
  /** Names that the stack being read can use. */
  private names = new Set<string>();

  constructor(private readonly module: Module, private readonly definitions: Definitions, private readonly library: string) {
    this.patterns = buildPatterns(definitions);
    this.source = module.source;
  }

  private text(node: { from: number; to: number }): string {
    return this.source.slice(node.from, node.to);
  }

  program(): Program {
    const statements = this.module.body.children;
    const helpers = this.findHelpers();
    const rest = statements.filter((statement) => !helpers.some(([from, to]) => statement.from >= from && statement.to <= to));
    const python: string[] = [];
    const variables: Variable[] = [];
    const functions: [string, Node, number][] = [];

    const create = rest.findIndex((statement) => this.text(statement) === CREATE);
    let first = create;
    for (const line of [...IMPORTS].reverse()) if (first > 0 && this.text(rest[first - 1] as Node) === line) first--;
    if (first > 0) python.push(this.source.slice(0, (rest[first] as Node).from).trimEnd());

    rest.forEach((statement, i) => {
      if (i <= create || this.isMain(statement)) return;
      const name = this.newVariable(statement);
      const value = name === null ? undefined : literal(statement.children[1] as Node);
      if (name !== null && value !== undefined) {
        variables.push({ name, value });
        this.globals.add(name);
      } else if (statement.kind === "function" && (["start", "update", "update_slow"].includes(statement.text) || this.isNew(statement.text))) {
        functions.push([statement.text, statement.children[0] as Node, rest[i + 1]?.from ?? this.source.length]);
        this.functions.add(statement.text);
      } else python.push(this.text(statement));
    });

    const stacks = new Map(functions.map(([name, body, to]) => [name, this.stack(body, to)]));
    const named: FunctionStack[] = [];
    for (const [name, body] of stacks) if (!["start", "update", "update_slow"].includes(name)) named.push({ name, body });
    const slow = stacks.get("update_slow");
    return {
      format: "racecar-neo-modblocks",
      version: 1,
      library: this.library,
      ...(python.length > 0 ? { python: python.join("\n\n") } : {}),
      variables,
      program: {
        start: stacks.get("start") ?? [],
        update: stacks.get("update") ?? [],
        ...(slow ? { update_slow: slow } : {}),
        functions: named,
      },
    };
  }

  /** Support code is recognized by its exact text. Returns the places it takes. */
  private findHelpers(): [number, number][] {
    const places: [number, number][] = [];
    for (const helper of this.definitions.helpers.values()) {
      const text = `\n${helper.python.join("\n")}\n`;
      const at = this.source.indexOf(text);
      if (at < 0) continue;
      this.helpers.add(helper.name);
      places.push([at + 1, at + text.length]);
    }
    return places;
  }

  private isNew(name: string): boolean {
    return NAME.test(name) && !RESERVED.has(name) && !this.helpers.has(name) && !this.globals.has(name) && !this.functions.has(name);
  }

  private newVariable(statement: Node): string | null {
    const [target] = statement.children;
    return statement.kind === "assign" && target?.kind === "name" && this.isNew(target.text) ? target.text : null;
  }

  private isMain(statement: Node): boolean {
    return statement.kind === "if" && /^__name__ == ["']__main__["']$/.test(this.text(statement.children[0] as Node));
  }

  private stack(body: Node, to: number): Block[] {
    this.names = new Set(this.globals);
    const add = (node: Node): void => {
      const [target] = node.children;
      if ((node.kind === "assign" || node.kind === "for") && target?.kind === "name") this.names.add(target.text);
      node.children.forEach(add);
    };
    add(body);
    return this.blocks(body, to);
  }

  /** to is where the code after this stack starts; comments before it can belong to the stack. */
  private blocks(body: Node, to: number): Block[] {
    const [first] = body.children;
    if (!first) return [];
    const column = columnOf(this.source, first.from);
    const inside = (comment: Comment): boolean =>
      comment.ownLine &&
      comment.column === column &&
      comment.from >= body.from &&
      comment.from < to &&
      !body.children.some((statement) => comment.from > statement.from && comment.from < statement.to);
    const parts: (Node | Comment)[] = [...body.children, ...this.module.comments.filter(inside)];
    parts.sort((a, b) => a.from - b.from);

    const result: Block[] = [];
    let previous: Node | Comment | undefined;
    parts.forEach((part, i) => {
      const last = result[result.length - 1];
      if (!("kind" in part)) {
        const text = this.text(part).slice(1).replace(/^ /, "");
        const joins = previous && !("kind" in previous) && last?.inputs;
        if (joins) last.inputs = { text: `${last.inputs?.text as string}\n${text}` };
        else result.push({ block: "python.comment", inputs: { text } });
      } else if (part.kind !== "global" && !(part.kind === "pass" && body.children.every((statement) => ["pass", "global"].includes(statement.kind)))) {
        const block = this.statement(part, parts[i + 1]?.from ?? to);
        if (block.block === "python.code" && last?.block === "python.code") {
          last.inputs = { code: `${last.inputs?.code as string}\n${block.inputs?.code as string}` };
        } else result.push(block);
      }
      previous = part;
    });
    return result;
  }

  private statement(statement: Node, to: number): Block {
    let best: { block: Block; cost: number; slots: Slots; pattern: Pattern } | undefined;
    for (const pattern of this.candidates(this.patterns.statements, statement)) {
      const found = this.fill(pattern, statement);
      if (found && (!best || found.cost < best.cost)) best = { ...found, pattern };
    }
    if (!best) {
      const column = columnOf(this.source, statement.from);
      return { block: "python.code", inputs: { code: this.text(statement).trimEnd().replace(new RegExp(`\\n {${column}}`, "g"), "\n") } };
    }
    const stacks = statement.children.filter((child) => child.kind === "body");
    if (stacks.length > 0) {
      const bodies = best.pattern.definition.bodies ?? [];
      best.block.bodies = Object.fromEntries(
        stacks.map((stack, i) => [bodies[i]?.name ?? "", this.blocks(stack, this.clause(stacks[i + 1]) ?? to)])
      );
    }
    return best.block;
  }

  /** Start of the line with else or elif. */
  private clause(next: Node | undefined): number | undefined {
    if (!next) return undefined;
    return this.source.lastIndexOf("\n", next.from - 1) + 1;
  }

  private fill(pattern: Pattern, code: Node): { block: Block; cost: number; slots: Slots } | null {
    const { definition, choices } = pattern;
    if (definition.helpers?.some((name) => !this.helpers.has(name))) return null;
    const slots: Slots = new Map();
    if (!matches(pattern.tree, code, definition, slots)) return null;
    const inputs: Record<string, InputValue> = {};
    let cost = BLOCK_COST + slots.size;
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
    const value = code.kind === "list" ? undefined : literal(code);
    if (value !== undefined && this.accepts(value, input)) return { value, cost: 0 };
    if (code.kind === "list" && (input.type === "list" || input.type === "any")) {
      const found = this.list(code.children);
      if (found) return found;
    }
    let best: Found | null = null;
    for (const pattern of this.candidates(this.patterns.values, code)) {
      if (!this.fits(pattern.definition, input)) continue;
      const found = this.fill(pattern, code);
      if (!found || (best && found.cost >= best.cost)) continue;
      if (input.integer && !isWhole(found.block, this.definitions)) continue;
      best = { value: found.block, cost: found.cost };
    }
    const text = this.text(code);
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

/** Lines of the source that the blocks would change. */
function compare(source: string, result: string): Problem[] {
  const lines = source.split("\n");
  const others = result.split("\n");
  const i = lines.findIndex((line, index) => line !== others[index]);
  if (i < 0 && lines.length === others.length) return [];
  return [{ path: `line ${i < 0 ? lines.length : i + 1}`, code: "no_block", message: "Blocks cannot show this line." }];
}

/** Turns Python into a saved program. Throws PythonError when the blocks would not give the same Python. */
export function readPython(source: string, definitions: Definitions, library: string): Program {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const program = new Reader(parsePython(text), definitions, library).program();
  let problems: Problem[];
  try {
    problems = compare(text, generate(program, definitions, { allowEmpty: true }));
  } catch (error) {
    if (!(error instanceof ProgramError)) throw error;
    problems = error.problems;
  }
  if (problems.length > 0) throw new PythonError(problems);
  return program;
}
