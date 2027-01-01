import { Block, BlockDefinition, Definitions, InputDefinition, InputType, Problem } from "./types";

const FORMAT = "racecar-neo-modblocks";
const VERSION = 1;
export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Python keywords, plus names that generated code uses itself. */
export const RESERVED = new Set(
  (
    "False None True and as assert async await break class continue def del elif else except finally for from " +
    "global if import in is lambda nonlocal not or pass raise return try while with yield " +
    "rc rc_utils racecar_core racecar_utils cv cv2 start update update_slow print range len list str abs min max round int _ _____ __name__"
  ).split(" ")
);

/** What each type of slot takes, as shown to students. */
const SLOT_NEEDS: Partial<Record<InputType, string>> = {
  number: "a number",
  boolean: "true or false",
  text: "text",
  color: "a color",
  list: "a list",
  image: "an image",
  contour: "a contour",
  range: "a color range",
  area: "an image area",
  marker: "a marker",
  object: "an object",
  matrix: "a dot matrix pattern",
  point: "a map point",
  any: "a value",
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function has(object: Json, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** False only for a number that can have a fraction; a variable's value is not known here. */
export function isWhole(value: unknown, definitions: Definitions): boolean {
  if (typeof value === "number") return Number.isInteger(value);
  const definition = isObject(value) ? definitions.blocks.get(String(value.block)) : undefined;
  if (!isObject(value) || definition?.returns !== "number" || definition.whole === true) return true;
  const inputs = value.inputs;
  if (definition.whole !== "inputs" || !isObject(inputs)) return false;
  return Object.keys(definition.inputs).every((name) => isWhole(inputs[name], definitions));
}

/** An optional argument without a value of its own: the library chooses when the slot is empty. */
export function mayStayEmpty(input: InputDefinition): boolean {
  return (input.keyword !== undefined || input.trailing === true) && input.default === null;
}

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

interface Stack {
  path: string;
  sets: Set<string>;
  gets: { name: string; path: string }[];
  runs: { name: string; path: string }[];
  hasCode: boolean;
}

class Validator {
  readonly problems: Problem[] = [];
  private readonly globals = new Set<string>();
  private readonly functions = new Set<string>();
  /** Code at the top of the file, which can define names. */
  private python = "";
  /** Blocks that need another one before them, and the blocks that they need, in the order they run. */
  private readonly order: { id: string; needs?: string | undefined; path: string }[] = [];
  private readonly needed: Set<string>;
  /** Names that support code of this program defines. */
  private readonly helpers = new Set<string>();

  constructor(private readonly definitions: Definitions, private readonly allowEmpty: boolean) {
    this.needed = new Set([...definitions.blocks.values()].flatMap((block) => block.needs ?? []));
  }

  private report(path: string, code: string, message: string): void {
    this.problems.push({ path, code, message });
  }

  private checkKeys(object: Json, allowed: string[], path: string): void {
    for (const key of Object.keys(object)) {
      if (!allowed.includes(key)) this.report(path ? `${path}.${key}` : key, "unknown_field", `Unknown field "${key}".`);
    }
  }

  private checkNewName(name: unknown, path: string): name is string {
    if (typeof name !== "string" || !NAME.test(name)) {
      this.report(path, "bad_name", "Use only letters, digits, and underscores. Start with a letter or an underscore.");
      return false;
    }
    if (this.helpers.has(name)) {
      this.report(path, "reserved_name", `Other blocks in this program use "${name}". Choose another name.`);
      return false;
    }
    if (RESERVED.has(name)) {
      this.report(path, "reserved_name", `"${name}" is reserved. Choose another name.`);
      return false;
    }
    return true;
  }

  private inPython(name: string): boolean {
    return new RegExp(`\\b${name}\\b`).test(this.python);
  }

  private findHelpers(value: unknown): void {
    if (Array.isArray(value)) value.forEach((item) => this.findHelpers(item));
    if (!isObject(value)) return;
    const names = typeof value.block === "string" ? (this.definitions.blocks.get(value.block)?.helpers ?? []) : [];
    const add = (name: string): void => {
      this.helpers.add(name);
      this.definitions.helpers.get(name)?.requires.forEach(add);
    };
    names.forEach(add);
    // Only these blocks need the name, so other programs can use it for a variable.
    if (typeof value.block === "string" && this.definitions.blocks.get(value.block)?.python?.startsWith("modules.")) this.helpers.add("modules");
    Object.values(value).forEach((item) => this.findHelpers(item));
  }

  check(file: unknown): void {
    if (!isObject(file) || file.format !== FORMAT) {
      this.report("format", "bad_format", "This is not a RACECAR Neo block program.");
      return;
    }
    if (file.version !== VERSION) {
      this.report("version", "bad_version", `Format version ${String(file.version)} is not supported.`);
      return;
    }
    this.checkKeys(file, ["format", "version", "library", "python", "variables", "program", "layout"], "");
    if (typeof file.library !== "string" || !/^v[0-9A-Za-z.-]+$/.test(file.library)) {
      this.report("library", "bad_library", "Enter a library tag, such as v0.9.4-bot.");
    }
    if (has(file, "python") && (typeof file.python !== "string" || file.python.trim() === "")) {
      this.report("python", "bad_value", "Enter code.");
    }
    const program = file.program;
    if (!isObject(program)) {
      this.report("program", "bad_type", "The program is missing.");
      return;
    }
    this.checkKeys(program, ["start", "update", "update_slow", "functions"], "program");
    this.python = String(file.python ?? "");
    this.findHelpers(program);
    this.checkVariables(file.variables);
    const functions = this.checkFunctionNames(program.functions);

    const stacks: { name: string | null; stack: Stack }[] = [
      { name: null, stack: this.checkStack(program.start, "program.start") },
      { name: null, stack: this.checkStack(program.update, "program.update") },
    ];
    if (has(program, "update_slow")) {
      stacks.push({ name: null, stack: this.checkStack(program.update_slow, "program.update_slow") });
    }
    functions.forEach((entry, i) => {
      const stack = this.checkStack(entry.body, `program.functions[${i}].body`);
      stacks.push({ name: typeof entry.name === "string" ? entry.name : null, stack });
    });
    for (const { stack } of stacks) this.checkNames(stack);
    this.checkCycles(stacks);
    if (!this.allowEmpty && !stacks.some(({ stack }) => stack.hasCode)) this.checkOrder();
    this.checkLayout(file.layout);
  }

  private checkVariables(variables: unknown): void {
    if (!Array.isArray(variables)) {
      this.report("variables", "bad_type", "Variables must be a list.");
      return;
    }
    variables.forEach((variable: unknown, i) => {
      const path = `variables[${i}]`;
      if (!isObject(variable)) {
        this.report(path, "bad_type", "A variable must have a name and a value.");
        return;
      }
      this.checkKeys(variable, ["name", "value"], path);
      if (this.checkNewName(variable.name, `${path}.name`)) {
        if (this.globals.has(variable.name)) {
          this.report(`${path}.name`, "duplicate_name", `"${variable.name}" is used twice. Choose another name.`);
        }
        this.globals.add(variable.name);
      }
      const stack: Stack = { path, sets: new Set(), gets: [], runs: [], hasCode: false };
      this.checkValue(variable.value, { type: "any" }, `${path}.value`, stack);
      for (const get of stack.gets) {
        const earlier = variables.slice(0, i).some((other: unknown) => isObject(other) && other.name === get.name);
        if (!earlier && !this.inPython(get.name)) this.report(get.path, "unknown_variable", `Put "${get.name}" above this variable.`);
      }
    });
  }

  private checkFunctionNames(functions: unknown): Json[] {
    if (!Array.isArray(functions)) {
      this.report("program.functions", "bad_type", "Functions must be a list.");
      return [];
    }
    return functions.map((entry: unknown, i) => {
      const path = `program.functions[${i}]`;
      if (!isObject(entry)) {
        this.report(path, "bad_type", "A function must have a name and a body.");
        return { body: [] };
      }
      this.checkKeys(entry, ["name", "body"], path);
      if (this.checkNewName(entry.name, `${path}.name`)) {
        if (this.functions.has(entry.name) || this.globals.has(entry.name)) {
          this.report(`${path}.name`, "duplicate_name", `"${entry.name}" is used twice. Choose another name.`);
        }
        this.functions.add(entry.name);
      }
      return entry;
    });
  }

  private checkStack(blocks: unknown, path: string): Stack {
    const stack: Stack = { path, sets: new Set(), gets: [], runs: [], hasCode: false };
    this.checkBlocks(blocks, path, stack);
    return stack;
  }

  private checkBlocks(blocks: unknown, path: string, stack: Stack): void {
    if (!Array.isArray(blocks)) {
      this.report(path, "bad_type", "A stack must be a list of blocks.");
      return;
    }
    blocks.forEach((block: unknown, i) => {
      const definition = this.checkBlock(block, `${path}[${i}]`, stack);
      if (definition && definition.kind !== "statement" && definition.kind !== "container") {
        this.report(`${path}[${i}]`, "bad_connection", `Block "${definition.id}" cannot be stacked.`);
      }
    });
  }

  private checkBlock(block: unknown, path: string, stack: Stack): BlockDefinition | null {
    if (!isObject(block) || typeof block.block !== "string") {
      this.report(path, "bad_type", "A block must have a block id.");
      return null;
    }
    const definition = this.definitions.blocks.get(block.block);
    if (!definition) {
      this.report(path, "unknown_block", `Unknown block "${block.block}".`);
      return null;
    }
    if (definition.needs || this.needed.has(definition.id)) this.order.push({ id: definition.id, needs: definition.needs, path });
    this.checkKeys(block, definition.bodies ? ["block", "inputs", "bodies"] : ["block", "inputs"], path);

    const inputs = block.inputs === undefined ? {} : block.inputs;
    if (!isObject(inputs)) {
      this.report(`${path}.inputs`, "bad_type", "Inputs must be named values.");
    } else {
      this.checkKeys(inputs, Object.keys(definition.inputs), `${path}.inputs`);
      for (const [name, input] of Object.entries(definition.inputs)) {
        const at = `${path}.inputs.${name}`;
        if (!has(inputs, name)) this.report(at, "missing_input", `Input "${name}" is missing.`);
        else this.checkValue(inputs[name], input, at, stack);
      }
      for (const [key, input] of Object.entries(definition.inputs)) {
        const name = inputs[key];
        if (input.type !== "variable" || typeof name !== "string") continue;
        if (input.access === "set") stack.sets.add(name);
        else stack.gets.push({ name, path: `${path}.inputs.${key}` });
      }
      if (definition.id === "functions.run" && typeof inputs.name === "string") {
        stack.runs.push({ name: inputs.name, path: `${path}.inputs.name` });
      }
    }

    if (definition.bodies) {
      const bodies = block.bodies === undefined ? {} : block.bodies;
      if (!isObject(bodies)) {
        this.report(`${path}.bodies`, "bad_type", "Bodies must be named stacks.");
      } else {
        this.checkKeys(bodies, definition.bodies.map((body) => body.name), `${path}.bodies`);
        for (const body of definition.bodies) {
          if (has(bodies, body.name)) this.checkBlocks(bodies[body.name], `${path}.bodies.${body.name}`, stack);
          else if (!body.optional) this.report(`${path}.bodies.${body.name}`, "missing_body", `Stack "${body.name}" is missing.`);
        }
      }
    }
    return definition;
  }

  private checkValue(value: unknown, input: InputDefinition, path: string, stack: Stack): void {
    if (value === null && input.type !== "code" && input.type !== "comment") {
      if (!this.allowEmpty && !mayStayEmpty(input)) this.report(path, "empty_slot", "Fill in this empty slot.");
      return;
    }
    switch (input.type) {
      case "choice":
        if (typeof value !== "string" || !(input.options ?? []).includes(value)) {
          this.report(path, "bad_choice", `Choose one of: ${(input.options ?? []).join(", ")}.`);
        }
        return;
      case "variable":
        if (this.checkNewName(value, path) && this.functions.has(value)) {
          this.report(path, "duplicate_name", `"${value}" is already the name of a function.`);
        }
        return;
      case "function":
        if (typeof value !== "string" || !this.functions.has(value)) {
          this.report(path, "unknown_function", `Function "${String(value)}" is not defined.`);
        }
        return;
      case "code":
        if (typeof value !== "string" || value.trim() === "" || (!input.multiline && /[\r\n]/.test(value))) {
          this.report(path, "bad_value", input.multiline ? "Enter code." : "Enter one line of code.");
        } else stack.hasCode = true;
        return;
      case "comment":
        if (typeof value !== "string") this.report(path, "bad_value", "Enter text.");
        return;
      default:
        break;
    }

    if (isObject(value)) {
      const definition = this.checkBlock(value, path, stack);
      if (!definition) return;
      // The generator writes support functions below the variables.
      if (path.startsWith("variables") && (definition.helpers || definition.needs)) {
        this.report(path, "bad_value", "A starting value cannot use this block.");
      }
      const fits = input.type === "any" || definition.returns === "any" || definition.returns === input.type;
      if (definition.kind !== "value" || !fits) {
        this.report(path, "bad_connection", `Block "${definition.id}" does not fit. This slot needs ${SLOT_NEEDS[input.type]}.`);
      } else if (input.integer && !isWhole(value, this.definitions)) {
        this.report(path, "bad_value", "This slot needs a whole number. Round this value.");
      }
      return;
    }
    this.checkLiteral(value, input, path, stack);
  }

  private checkLiteral(value: unknown, input: InputDefinition, path: string, stack: Stack): void {
    const accepts = (type: string): boolean => input.type === type || input.type === "any";
    if (typeof value === "number" && Number.isFinite(value) && accepts("number")) {
      if (input.integer && !Number.isInteger(value)) this.report(path, "bad_value", "Enter a whole number.");
      if ((input.min !== undefined && value < input.min) || (input.max !== undefined && value > input.max)) {
        const limits =
          input.max === undefined ? `${input.min} or more` : input.min === undefined ? `${input.max} or less` : `from ${input.min} to ${input.max}`;
        this.report(path, "out_of_range", `Enter a number ${limits}.`);
      }
      return;
    }
    if (typeof value === "boolean" && accepts("boolean")) return;
    if (typeof value === "string" && accepts("text")) {
      if (input.hex && !HEX_COLOR.test(value)) this.report(path, "bad_value", "Enter a color such as #00a0ff.");
      return;
    }
    if (Array.isArray(value) && input.type === "color") {
      const valid = value.length === 3 && value.every((part) => Number.isInteger(part) && part >= 0 && part <= 255);
      if (!valid) this.report(path, "bad_value", "A color has three whole numbers from 0 to 255.");
      return;
    }
    if (Array.isArray(value) && accepts("list")) {
      value.forEach((item: unknown, i) => this.checkValue(item, { type: input.items ?? "any" }, `${path}[${i}]`, stack));
      return;
    }
    this.report(path, "bad_value", `This slot needs ${SLOT_NEEDS[input.type]}.`);
  }

  /** A code block may set names, so a stack that holds one is not checked. */
  private checkNames(stack: Stack): void {
    if (stack.hasCode) return;
    for (const { name, path } of stack.gets) {
      if (!stack.sets.has(name) && !this.globals.has(name) && !this.inPython(name)) {
        this.report(path, "unknown_variable", `Set "${name}" in this stack first.`);
      }
    }
  }

  /** Reports the first block in each stack that runs before the one it needs. Code and functions can hold that one too. */
  private checkOrder(): void {
    for (const id of this.needed) {
      const places = this.order.filter((entry) => entry.id === id).map((entry) => entry.path);
      if (this.inPython(id) || places.some((path) => path.startsWith("program.functions"))) continue;
      const users = this.order.filter((entry) => entry.needs === id);
      const label = (this.definitions.blocks.get(id)?.label ?? id).split(":")[0];
      const start = users.find((entry) => entry.path.startsWith("program.start["));
      if (start && !places.some((path) => path.startsWith("program.start["))) this.report(start.path, "wrong_stack", 'Move this block to "on update".');
      const first = this.order.find((entry) => entry.path.startsWith("program.update[") && (entry.id === id || entry.needs === id));
      const user = first ?? users.find((entry) => entry !== start && !entry.path.startsWith("program.start["));
      if (user && user.id !== id) this.report(user.path, "missing_block", `Put "${label}" first in "on update".`);
    }
  }

  /** A function that runs itself would keep update() from returning. */
  private checkCycles(stacks: { name: string | null; stack: Stack }[]): void {
    const calls = new Map<string, Stack["runs"]>();
    for (const { name, stack } of stacks) if (name !== null) calls.set(name, stack.runs);
    const reaches = (from: string, target: string, seen: Set<string>): boolean => {
      if (from === target) return true;
      if (seen.has(from)) return false;
      seen.add(from);
      return (calls.get(from) ?? []).some((run) => reaches(run.name, target, seen));
    };
    for (const [name, runs] of calls) {
      for (const run of runs) {
        if (reaches(run.name, name, new Set())) {
          this.report(run.path, "function_loop", `Function "${name}" runs itself.`);
        }
      }
    }
  }

  private checkLayout(layout: unknown): void {
    if (layout === undefined) return;
    if (!isObject(layout)) {
      this.report("layout", "bad_type", "Layout must map stacks to positions.");
      return;
    }
    for (const [name, position] of Object.entries(layout)) {
      if (!isObject(position) || typeof position.x !== "number" || typeof position.y !== "number") {
        this.report(`layout.${name}`, "bad_type", "A position needs x and y.");
      }
    }
  }
}

export interface ValidateOptions {
  /** Accept empty slots, for lab files with blanks. */
  allowEmpty?: boolean;
}

export function validate(file: unknown, definitions: Definitions, options: ValidateOptions = {}): Problem[] {
  const validator = new Validator(definitions, options.allowEmpty ?? false);
  validator.check(file);
  return validator.problems;
}

export function isBlock(value: unknown): value is Block {
  return isObject(value);
}
