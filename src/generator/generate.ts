import { Block, Definitions, InputDefinition, InputValue, Problem, Program } from "./types";
import { isBlock, validate, ValidateOptions } from "./validate";

const INDENT = "    ";
const EMPTY_SLOT = "_____";
/** Imports that a program gets when its code uses the name. */
const OPTIONAL_IMPORTS = {
  cv: "import cv2 as cv",
  rc_utils: "import racecar_utils as rc_utils",
};
const SPREAD_ORDER = 6;
const NEGATIVE_NUMBER_ORDER = 8;
const HIGHEST_ORDER = 9;

export class ProgramError extends Error {
  constructor(readonly problems: Problem[]) {
    super(problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n"));
  }
}

/** Fills {name} placeholders in one pass, so inserted text is never expanded again. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => values[name] ?? "");
}

function indent(lines: string[]): string[] {
  return lines.map((line) => (line.trim() === "" ? "" : INDENT + line));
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

  generate(): string {
    const { start, update, update_slow: updateSlow, functions } = this.file.program;
    const stacks = functions.map((entry) => this.stack("event.function", entry.body, { name: entry.name }));
    stacks.push(this.stack("event.start", start), this.stack("event.update", update));
    if (updateSlow) stacks.push(this.stack("event.update_slow", updateSlow));

    const sections: string[][] = [["rc = racecar_core.create_racecar()"]];
    const helpers = [...this.definitions.helpers.values()].filter((helper) => this.helpers.has(helper.name));
    const isFunction = (lines: string[]): boolean => (lines[0] ?? "").startsWith("def ");
    const setup = sections[0] as string[];
    for (const helper of helpers.filter((entry) => !isFunction(entry.python))) setup.push("", ...helper.python);
    if (this.file.variables.length > 0) setup.push("");
    for (const variable of this.file.variables) setup.push(`${variable.name} = ${this.value(variable.value)}`);
    for (const helper of helpers.filter((entry) => isFunction(entry.python))) sections.push(helper.python);
    sections.push(...stacks);
    sections.push([
      'if __name__ == "__main__":',
      `${INDENT}rc.set_start_update(start, update${updateSlow ? ", update_slow" : ""})`,
      `${INDENT}rc.go()`,
    ]);
    const code = sections.map((lines) => lines.join("\n")).join("\n\n\n") + "\n";
    const imports = ["import racecar_core"];
    const top = this.file.python?.replace(/\r\n?/g, "\n").trimEnd();
    const uses = (name: keyof typeof OPTIONAL_IMPORTS): boolean => new RegExp(`\\b${name}\\.`).test(`${top}\n${code}`);
    const has = (line: string): boolean => (top ?? "").split("\n").includes(line);
    if (uses("rc_utils") && !has(OPTIONAL_IMPORTS.rc_utils)) imports.push(OPTIONAL_IMPORTS.rc_utils);
    if (uses("cv") && !has(OPTIONAL_IMPORTS.cv)) imports.unshift(OPTIONAL_IMPORTS.cv, "");
    return `${top ? `${top}\n\n` : ""}${imports.join("\n")}\n\n${code}`;
  }

  private stack(event: string, blocks: Block[], inputs: Record<string, string> = {}): string[] {
    const body = this.body(blocks);
    const assigned = [...this.globals].filter((name) => this.assigns(blocks, name));
    if (assigned.length > 0) body.unshift(`global ${assigned.join(", ")}`);
    return [fill(this.definitions.blocks.get(event)?.python ?? "", inputs), ...indent(body)];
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

  private body(blocks: Block[]): string[] {
    const lines = blocks.flatMap((block) => this.statement(block));
    return lines.some(isExecutable) ? lines : [...lines, "pass"];
  }

  private statement(block: Block): string[] {
    const { definition, values } = this.resolve(block);
    if (!definition.bodies) return fill(definition.python ?? "", values).split("\n");
    return definition.bodies.flatMap((body) => {
      const blocks = block.bodies?.[body.name];
      return blocks ? [fill(body.python, values), ...indent(this.body(blocks))] : [];
    });
  }

  private resolve(block: Block) {
    const definition = this.definitions.blocks.get(block.block);
    if (!definition) throw new Error(`Unknown block "${block.block}".`);
    for (const name of definition.helpers ?? []) this.addHelper(name);
    const values: Record<string, string> = {};
    for (const [name, input] of Object.entries(definition.inputs)) {
      values[name] = this.input(block.inputs?.[name] ?? null, input);
    }
    return { definition, values };
  }

  private addHelper(name: string): void {
    this.helpers.add(name);
    for (const required of this.definitions.helpers.get(name)?.requires ?? []) this.addHelper(required);
  }

  private input(value: InputValue, input: InputDefinition): string {
    if (value === null) return EMPTY_SLOT;
    if (input.spread) {
      return Array.isArray(value) ? value.map((item) => this.value(item)).join(", ") : `*${this.value(value, SPREAD_ORDER)}`;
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

  /** Adds parentheses to code of a lower order than the place it goes to needs. */
  private value(value: InputValue, order = 0): string {
    if (value === null) return EMPTY_SLOT;
    if (typeof value === "boolean") return value ? "True" : "False";
    if (typeof value === "number") return value < 0 && order > NEGATIVE_NUMBER_ORDER ? `(${value})` : String(value);
    if (typeof value === "string") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((item) => this.value(item)).join(", ")}]`;
    if (!isBlock(value)) throw new Error("Unexpected value.");
    const { definition, values } = this.resolve(value);
    const code = fill(definition.python ?? "", values);
    return (definition.order ?? HIGHEST_ORDER) < order ? `(${code})` : code;
  }
}

/** Turns a saved program into Python. Throws ProgramError when the program has problems. */
export function generate(file: unknown, definitions: Definitions, options: ValidateOptions = {}): string {
  const problems = validate(file, definitions, options);
  if (problems.length > 0) throw new ProgramError(problems);
  return new Generator(file as Program, definitions).generate();
}
