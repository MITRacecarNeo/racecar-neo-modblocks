import { indent } from "./lines";
import { Block, BodyDefinition, Definitions, FunctionStack, InputDefinition, InputValue, Problem, Program, Variable } from "./types";
import { isBlock, validate, ValidateOptions } from "./validate";

const INDENT = "    ";
const CORE = "import racecar_core";
const CREATE = "rc = racecar_core.create_racecar()";
const EMPTY_SLOT = "_____";
/** Imports that a program gets when its code uses the name. */
const OPTIONAL_IMPORTS = {
  cv: "import cv2 as cv",
  modules: "import racecar_modules as modules",
  rc_utils: "import racecar_utils as rc_utils",
};
const SPREAD_ORDER = 6;
const NEGATIVE_NUMBER_ORDER = 8;
/** A program's own variable, function, or import with the name that Modules blocks use. */
const OWN_MODULES = /^\s*(global\b.*\bmodules\b|modules\s*=(?!=)|for\b.*\bmodules\b.*\bin\b|def\s+modules\b|(from|import)\b.*\bmodules\b)/m;
/** Code that needs parentheses inside an f-string. */
const FORMAT_LIMITS = /^\{|\blambda\b|:=/;
const HIGHEST_ORDER = 9;
/** Code that gives the same value each time: a name, a part of an object, or an item. */
const PLAIN = /^[A-Za-z_][\w.]*(\[[\w.]+\])*$/;

/** The part of the saved program that a line of Python comes from. The program itself is the code at the top. */
export type Owner = Block | Variable | FunctionStack | Program;

interface Line {
  text: string;
  owner?: Owner | undefined;
}

export interface Generated {
  python: string;
  /** For each line of the Python, its part of the program. */
  owners: (Owner | undefined)[];
}

function toLines(texts: string[], owner?: Owner): Line[] {
  return texts.map((text) => ({ text, owner }));
}

function indentLines(lines: Line[]): Line[] {
  return indent(lines.map((line) => line.text)).map((text, i) => ({ text, owner: lines[i]?.owner }));
}

export class ProgramError extends Error {
  constructor(readonly problems: Problem[]) {
    super(problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n"));
  }
}

/** Fills {name} placeholders in one pass, so inserted text is never expanded again. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => values[name] ?? "");
}

/** Takes an argument out of a call, or an item out of a list, with one of the commas around it. */
export function withoutArgument(template: string, name: string): string {
  return template.replace(new RegExp(`(\\(|, )\\{${name}\\}(, )?`), (_match, before: string, after?: string) =>
    before === "(" ? "(" : (after ?? "")
  );
}

/** The stack of else, when it holds only another if. */
export function joinedBlock(block: Block, body: BodyDefinition): Block | undefined {
  const [only, ...more] = block.bodies?.[body.name] ?? [];
  return body.joined && only?.block === block.block && more.length === 0 ? only : undefined;
}

function isExecutable(line: string): boolean {
  const text = line.trim();
  return text !== "" && !text.startsWith("#");
}

class Generator {
  private readonly helpers = new Set<string>();
  private readonly globals: Set<string>;

  constructor(private readonly file: Program, private readonly definitions: Definitions) {
    this.globals = new Set(file.variables.map((variable) => variable.name));
  }

  generate(): Generated {
    const { start, update, update_slow: updateSlow, functions } = this.file.program;
    const stacks = functions.map((entry) => this.stack("event.function", entry.body, { name: entry.name }, entry));
    stacks.push(this.stack("event.start", start), this.stack("event.update", update));
    if (updateSlow) stacks.push(this.stack("event.update_slow", updateSlow));

    const top = this.file.python?.replace(/\r\n?/g, "\n").trimEnd();
    const topLines = (top ?? "").split("\n").map((line) => line.replace(/\s+#.*$/, "").trimEnd().replace(/(\S)\s+/g, "$1 "));
    const has = (line: string): boolean => topLines.includes(line);
    const sections: Line[][] = [has(CREATE) ? [] : toLines([CREATE])];
    const helpers = [...this.definitions.helpers.values()].filter((helper) => this.helpers.has(helper.name));
    const isFunction = (lines: string[]): boolean => (lines[0] ?? "").startsWith("def ");
    const setup = sections[0] as Line[];
    for (const helper of helpers.filter((entry) => !isFunction(entry.python))) setup.push(...toLines(["", ...helper.python]));
    if (this.file.variables.length > 0) setup.push({ text: "" });
    for (const variable of this.file.variables) {
      setup.push({ text: `${variable.name} = ${this.value(variable.value)}`, owner: variable });
    }
    for (const helper of helpers.filter((entry) => isFunction(entry.python))) sections.push(toLines(helper.python));
    if (setup[0]?.text === "") setup.shift();
    if (setup.length === 0) sections.shift();
    sections.push(...stacks);
    sections.push(
      toLines([
        'if __name__ == "__main__":',
        `${INDENT}rc.set_start_update(start, update${updateSlow ? ", update_slow" : ""})`,
        `${INDENT}rc.go()`,
      ])
    );
    const lines = sections.flatMap((section, i) => (i === 0 ? section : [...toLines(["", ""]), ...section]));
    const code = lines.map((line) => line.text).join("\n");
    const imports = has(CORE) ? [] : [CORE];
    const uses = (name: keyof typeof OPTIONAL_IMPORTS): boolean => new RegExp(`\\b${name}\\.`).test(`${top}\n${code}`);
    if (uses("modules") && !OWN_MODULES.test(`${top}\n${code}`)) imports.push(OPTIONAL_IMPORTS.modules);
    if (uses("rc_utils") && !has(OPTIONAL_IMPORTS.rc_utils)) imports.push(OPTIONAL_IMPORTS.rc_utils);
    if (uses("cv") && !has(OPTIONAL_IMPORTS.cv)) imports.unshift(OPTIONAL_IMPORTS.cv, "");
    const header = top ? toLines(top.split("\n"), this.file) : [];
    const added = imports.join("\n").trimEnd();
    if (added !== "") header.push(...toLines(`${header.length > 0 ? "\n" : ""}${added}`.split("\n")));
    // Without a setup section, a function comes first.
    const all = [...header, ...toLines(setup.length > 0 ? [""] : ["", ""]), ...lines];
    return { python: all.map((line) => `${line.text}\n`).join(""), owners: all.map((line) => line.owner) };
  }

  private stack(event: string, blocks: Block[], inputs: Record<string, string> = {}, owner?: Owner): Line[] {
    const body = this.body(blocks);
    const assigned = [...this.globals].filter((name) => this.assigns(blocks, name));
    if (assigned.length > 0) body.unshift({ text: `global ${assigned.join(", ")}` });
    return [{ text: fill(this.definitions.blocks.get(event)?.python ?? "", inputs), owner }, ...indentLines(body)];
  }

  /** A code block that mentions a shared variable counts, because it may assign it. */
  private assigns(blocks: Block[], name: string): boolean {
    return blocks.some(
      (block) =>
        Object.entries(this.definitions.blocks.get(block.block)?.inputs ?? {}).some(
          ([key, input]) => input.access && block.inputs?.[key] === name
        ) ||
        (block.block === "python.code" && new RegExp(`\\b${name}\\b`).test(String(block.inputs?.code))) ||
        Object.values(block.bodies ?? {}).some((body) => this.assigns(body, name))
    );
  }

  private body(blocks: Block[]): Line[] {
    const lines = blocks.flatMap((block) => this.statement(block));
    return lines.some((line) => isExecutable(line.text)) ? lines : [...lines, { text: "pass" }];
  }

  private statement(block: Block): Line[] {
    const { definition, python, values } = this.resolve(block);
    return definition.bodies ? this.bodies(block, definition.bodies, values) : toLines(fill(python, values).split("\n"), block);
  }

  /** first is the line above the first stack, when it is not the one in the definition. */
  private bodies(block: Block, bodies: BodyDefinition[], values: Record<string, string>, first?: string): Line[] {
    return bodies.flatMap((body, i) => {
      const blocks = block.bodies?.[body.name];
      if (!blocks) return [];
      const joined = joinedBlock(block, body);
      if (joined) return this.bodies(joined, bodies, this.resolve(joined).values, body.joined?.python);
      return [
        { text: fill(i === 0 && first ? first : body.python, values), owner: block },
        ...indentLines(this.body(blocks)),
      ];
    });
  }

  private resolve(block: Block) {
    const definition = this.definitions.blocks.get(block.block);
    if (!definition) throw new Error(`Unknown block "${block.block}".`);
    for (const name of definition.helpers ?? []) this.addHelper(name);
    const values: Record<string, string> = {};
    let python = definition.python ?? "";
    const trailing = Object.entries(definition.inputs).filter(([, input]) => input.trailing);
    for (const [name, input] of trailing.reverse()) {
      if (JSON.stringify(block.inputs?.[name] ?? null) !== JSON.stringify(input.default)) break;
      python = withoutArgument(python, name);
    }
    for (const [name, input] of Object.entries(definition.inputs)) {
      const value = block.inputs?.[name] ?? null;
      if (input.keyword && !input.always && JSON.stringify(value) === JSON.stringify(input.default)) {
        python = withoutArgument(python, name);
        continue;
      }
      const code = input.trailing && value === null ? "None" : this.input(value, input);
      values[name] = input.keyword && !input.positional ? `${input.keyword}=${code}` : code;
    }
    return { definition, python, values };
  }

  private addHelper(name: string): void {
    this.helpers.add(name);
    for (const required of this.definitions.helpers.get(name)?.requires ?? []) this.addHelper(required);
  }

  input(value: InputValue, input: InputDefinition): string {
    if (value === null) return EMPTY_SLOT;
    if (input.spread) {
      return Array.isArray(value) ? value.map((item) => this.value(item)).join(", ") : `*${this.value(value, SPREAD_ORDER)}`;
    }
    if (input.format) return this.format(value);
    if (input.pair) {
      const code = this.value(value, input.order);
      return PLAIN.test(code) && value !== null ? `${code}[0], ${code}[1]` : `*${code}`;
    }
    switch (input.type) {
      case "choice":
        return input.python?.[String(value)] ?? String(value);
      case "variable":
      case "function":
        return String(value);
      case "code":
        return String(value).replace(/\r\n?/g, "\n").replace(/\n+$/, "");
      case "comment":
        return String(value)
          .split(/\r\n?|\n/)
          .map((line) => (line.trim() === "" ? "" : ` ${line.trimEnd()}`))
          .join("\n#");
      case "color":
        if (Array.isArray(value)) return `(${value.join(", ")})`;
        return this.value(value);
      default:
        return this.value(value, input.order);
    }
  }

  /** Before Python 3.12, code inside an f-string cannot have its quote, a backslash, or a #. */
  private format(value: InputValue): string {
    if (!Array.isArray(value)) return `"".join(map(str, ${this.value(value)}))`;
    const parts = value.map((item) => {
      if (typeof item === "string") return { text: JSON.stringify(item).slice(1, -1).replace(/[{}]/g, "$&$&"), code: "" };
      const code = this.value(item);
      return { text: "", code: FORMAT_LIMITS.test(code) ? `(${code})` : code };
    });
    const codes = parts.map((part) => part.code).filter((code) => code !== "");
    const all = codes.join("");
    if (/[\\#]/.test(all) || (all.includes('"') && all.includes("'"))) {
      return `"${parts.map((part) => (part.code ? "{}" : part.text)).join("")}".format(${codes.join(", ")})`;
    }
    const text = parts.map((part) => (part.code ? `{${part.code}}` : part.text)).join("");
    if (!all.includes('"')) return `f"${text}"`;
    const single = parts.map((part) => (part.code ? `{${part.code}}` : part.text.replace(/\\"/g, '"').replace(/'/g, "\\'"))).join("");
    return `f'${single}'`;
  }

  /** Adds parentheses to code of a lower order than the place it goes to needs. */
  private value(value: InputValue, order = 0): string {
    if (value === null) return EMPTY_SLOT;
    if (typeof value === "boolean") return value ? "True" : "False";
    if (typeof value === "number") return value < 0 && order > NEGATIVE_NUMBER_ORDER ? `(${value})` : String(value);
    if (typeof value === "string") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((item) => this.value(item)).join(", ")}]`;
    if (!isBlock(value)) throw new Error("Unexpected value.");
    const { definition, python, values } = this.resolve(value);
    const code = fill(python, values);
    return (definition.order ?? HIGHEST_ORDER) < order ? `(${code})` : code;
  }
}

/** Python of one value of an input. */
export function inputCode(value: InputValue, input: InputDefinition, definitions: Definitions): string {
  return new Generator({ variables: [] } as unknown as Program, definitions).input(value, input);
}

/** Turns a saved program into Python. Throws ProgramError when the program has problems. */
export function generate(file: unknown, definitions: Definitions, options: ValidateOptions = {}): string {
  return generateLines(file, definitions, options).python;
}

/** The same Python, with the part of the program that each line comes from. */
export function generateLines(file: unknown, definitions: Definitions, options: ValidateOptions = {}): Generated {
  const problems = validate(file, definitions, options);
  if (problems.length > 0) throw new ProgramError(problems);
  return new Generator(file as Program, definitions).generate();
}
