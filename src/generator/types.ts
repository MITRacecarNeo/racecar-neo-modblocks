/** Block definitions (src/definitions) and the saved program format (docs/program-format.md). */

export type Kind = "event" | "statement" | "container" | "value";

/** Types a value block can return and a value input can accept. */
export type ValueType = "number" | "boolean" | "text" | "color" | "list" | "image" | "contour" | "range" | "named_range" | "area" | "marker" | "object" | "matrix" | "point" | "any";

export type InputType = ValueType | "choice" | "variable" | "function" | "code" | "comment";

export interface InputDefinition {
  type: InputType;
  min?: number;
  max?: number;
  integer?: boolean;
  unit?: string;
  options?: string[];
  /** Python text of each option, when it is not the option itself. */
  python?: Record<string, string>;
  multiline?: boolean;
  /** The items of the list become separate arguments. */
  spread?: boolean;
  /** The items of the list become one text: an f-string. */
  format?: boolean;
  /** The two parts of the value become separate arguments. */
  pair?: boolean;
  /** Lowest order that fits without parentheses. See BlockDefinition.order. */
  order?: number;
  /** What the block does to a variable; without it, the block only reads the variable. */
  access?: "set" | "change";
  default?: unknown;
  /**
   * Python name of an optional argument. It is written as name=value, and left out when the value is the default.
   * With null as the default, the slot may stay empty.
   */
  keyword?: string;
  /** The keyword is written even when the value is the default. */
  always?: boolean;
  /** The argument is written without its name. Only the last of these can lack always. */
  positional?: boolean;
  /** A last item of a list in Python. It is left out with the later ones when all have their default. */
  trailing?: boolean;
  /** Type of the items of a list; any without it. */
  items?: ValueType;
  /** The text is a color such as #00a0ff. */
  hex?: boolean;
  /** The editor shows the input after the + button of the block is pressed, with this label. */
  more?: boolean;
  label?: string;
}

export interface BodyDefinition {
  name: string;
  python: string;
  label?: string;
  optional?: boolean;
  /** How the stack is written and shown when it holds only a block with the same id: elif in place of an if inside else. */
  joined?: { python: string; label: string };
}

export interface BlockDefinition {
  id: string;
  kind: Kind;
  category: string;
  /** Heading above the block in the toolbox. */
  group?: string;
  label: string;
  inputs: Record<string, InputDefinition>;
  python?: string;
  bodies?: BodyDefinition[];
  /** Other Python with the same meaning, accepted when Python is turned into blocks. inputs holds values that it leaves out. */
  also?: (string | { python: string; inputs: Record<string, string | number> })[];
  returns?: ValueType;
  /** How tightly the code holds together: 1 for any expression up to 9 for a call or a name. */
  order?: number;
  /** The number is always whole, or is whole when every input is. */
  whole?: true | "inputs";
  helpers?: string[];
  /** Id of a block that runs before this one in each update. */
  needs?: string;
  /** Library methods the block calls, as module.Class.method. */
  api?: string[];
  support: ("sim" | "car")[];
}

export interface HelperDefinition {
  name: string;
  requires: string[];
  python: string[];
}

export interface Definitions {
  blocks: Map<string, BlockDefinition>;
  helpers: Map<string, HelperDefinition>;
}

export type Color = [number, number, number];

/** null is an empty slot. */
export type InputValue = null | number | boolean | string | InputValue[] | Block;

export interface Block {
  block: string;
  inputs?: Record<string, InputValue>;
  bodies?: Record<string, Block[]>;
}

export interface Variable {
  name: string;
  value: InputValue;
}

export interface FunctionStack {
  name: string;
  body: Block[];
}

export interface Program {
  format: "racecar-neo-modblocks";
  version: 1;
  library: string;
  /** Code that no block shows, written at the top of the file. */
  python?: string;
  variables: Variable[];
  program: {
    start: Block[];
    update: Block[];
    update_slow?: Block[];
    functions: FunctionStack[];
  };
  layout?: Record<string, { x: number; y: number }>;
}

export interface Problem {
  /** Location in the saved program, such as program.start[0].inputs.time. */
  path: string;
  code: string;
  message: string;
}

export interface CategoryDefinition {
  id: string;
  label: string;
  fill: string;
  text: string;
  /** SVG path in a 24 by 24 box. */
  icon: string;
}
