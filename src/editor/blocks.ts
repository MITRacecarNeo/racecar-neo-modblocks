import { registerFieldMultilineInput } from "@blockly/field-multilineinput";
import * as Blockly from "blockly/core";

import { BlockDefinition, CategoryDefinition, InputDefinition, InputType } from "../generator/types";
import { BRANCHES, joinedBody, registerBranches } from "./branches";
import { defaultShadow } from "./convert";
import { CATEGORIES, DEFINITIONS } from "./definitions";
import { moreSettings, registerSettings, settingRow, SETTINGS } from "./settings";

/** Blocks that exist only in the editor. The saved program holds their values. */
export const NUMBER = "literal.number";
export const TEXT = "literal.text";
export const BOOLEAN = "literal.boolean";
export const LIST = "literal.list";
/** The block that a list of map points holds. */
export const POINT = "nav.point";
export const JSON_VALUE = "literal.json";
export const SHARED = "editor.shared";
/** Code at the top of the file. */
export const PYTHON = "editor.python";

/** Dropdown value for an empty choice. */
export const NO_CHOICE = "";

const ELSE = "+else";
const LONGEST_LIST = 10;
const FIELD_TYPES: InputType[] = ["choice", "variable", "function", "code", "comment"];

export function isField(input: InputDefinition): boolean {
  return FIELD_TYPES.includes(input.type);
}

export function bodyInput(name: string): string {
  return `body_${name}`;
}

/** A container with an optional stack has a second block type that shows it. */
export function blockType(id: string, showOptional: boolean): string {
  return showOptional ? id + ELSE : id;
}

export function definitionId(type: string): string {
  return type.endsWith(ELSE) ? type.slice(0, -ELSE.length) : type;
}

export function categoryIcon(category: CategoryDefinition, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" fill-rule="evenodd" d="${category.icon}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function field(name: string, input: InputDefinition): object {
  switch (input.type) {
    case "choice":
      return {
        type: "field_dropdown",
        name,
        options: [...(input.options ?? []).map((option) => [option, option]), ["(empty)", NO_CHOICE]],
      };
    case "code":
    case "comment":
      if (input.type === "comment" || input.multiline) return { type: "field_multilinetext", name, text: "" };
      return { type: "field_input", name, text: "" };
    default:
      return { type: "field_input", name, text: "name", spellcheck: false };
  }
}

function argument(name: string, input: InputDefinition): object {
  return isField(input) ? field(name, input) : { type: "input_value", name, check: input.type === "any" ? null : input.type };
}

function toBlockly(definition: BlockDefinition, showOptional: boolean): object {
  const category = CATEGORIES.find((entry) => entry.id === definition.category);
  if (!category) throw new Error(`Block "${definition.id}" has unknown category "${definition.category}".`);
  const args: object[] = [{ type: "field_image", src: categoryIcon(category, category.text), width: 18, height: 18, alt: "" }];
  const message = definition.label.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const input = definition.inputs[name] as InputDefinition;
    args.push(argument(name, input));
    return `%${args.length}`;
  });
  const json: Record<string, unknown> = {
    type: blockType(definition.id, showOptional),
    message0: `%1 ${message}`,
    args0: args,
    inputsInline: true,
    style: definition.category,
    extensions: [`category_${definition.category}`],
  };
  if (!definition.support.includes("sim")) json.tooltip = "Car only";
  if (joinedBody(definition)) json.mutator = BRANCHES;
  let line = 1;
  for (const [name, input] of moreSettings(definition)) {
    json.mutator = SETTINGS;
    json[`message${line}`] = `${input.label} %1 %2`;
    json[`args${line++}`] = [argument(name, input), { type: "input_end_row", name: settingRow(name) }];
  }
  for (const body of definition.bodies ?? []) {
    if (body.optional && !showOptional) continue;
    if (body.label) {
      json[`message${line}`] = `${body.label} %1`;
      json[`args${line++}`] = [{ type: "input_dummy", name: `label_${body.name}` }];
    }
    json[`message${line}`] = "%1";
    json[`args${line++}`] = [{ type: "input_statement", name: bodyInput(body.name) }];
  }
  if (definition.kind === "event") json.nextStatement = null;
  else if (definition.kind === "value") json.output = definition.returns === "any" ? null : definition.returns;
  else Object.assign(json, { previousStatement: null, nextStatement: null });
  return json;
}

function literal(type: string, category: string, output: string | null, args0: object): object {
  return { type, message0: "%1", args0: [args0], output, style: category, extensions: [`category_${category}`] };
}

export function itemInput(index: number): string {
  return `item${index}`;
}

/** What a new item of a list starts with: the type of item that the block around the list takes. */
function itemShadow(list: Blockly.Block): Blockly.serialization.blocks.State {
  const parent = list.getParent();
  const name = parent?.getInputWithBlock(list)?.name ?? "";
  const type = parent ? DEFINITIONS.blocks.get(definitionId(parent.type))?.inputs[name]?.items : undefined;
  return (type && defaultShadow({ type })) || { type: NUMBER, fields: { value: 0 } };
}

/** Lists and map points in a list go below each other, because side by side they get too wide. */
export function isStacked(types: (string | undefined)[]): boolean {
  return types.length > 1 && types.some((type) => type === LIST || type === POINT);
}

type ListBlock = Blockly.Block & { items: number; resize(items: number, filled: boolean): void };

/** A list value. Its dropdown sets the number of items. */
const LIST_BLOCK = {
  items: 0,

  init(this: ListBlock): void {
    // A file can hold a longer list than the menu offers.
    const sizes = (): [string, string][] =>
      Array.from({ length: Math.max(LONGEST_LIST, this.items) + 1 }, (_, size) => [String(size), String(size)]);
    const size = new Blockly.FieldDropdown(sizes, (value: string) => {
      this.resize(Number(value), true);
      return undefined;
    });
    this.appendDummyInput().appendField("list with").appendField(size, "size").appendField("items");
    this.setOutput(true, "list");
    this.setInputsInline(true);
    this.setStyle("list");
    Blockly.Extensions.apply("category_list", this, false);
  },

  resize(this: ListBlock, items: number, filled: boolean): void {
    while (this.items > items) this.removeInput(itemInput(--this.items));
    while (this.items < items) {
      const input = this.appendValueInput(itemInput(this.items++));
      if (filled) input.connection?.setShadowState(itemShadow(this));
    }
  },

  onchange(this: ListBlock): void {
    if ((this.workspace as Blockly.WorkspaceSvg).isDragging()) return;
    const types = Array.from({ length: this.items }, (_, i) => this.getInputTargetBlock(itemInput(i))?.type);
    const inline = !isStacked(types);
    if (inline === this.getInputsInline()) return;
    // The layout follows from the items, so undo has no step for it.
    Blockly.Events.disable();
    try {
      this.setInputsInline(inline);
    } finally {
      Blockly.Events.enable();
    }
  },

  saveExtraState(this: ListBlock): object {
    return { items: this.items };
  },

  loadExtraState(this: ListBlock, state: { items: number }): void {
    this.resize(state.items, false);
    (this.getField("size") as Blockly.FieldDropdown).getOptions(false);
    this.setFieldValue(String(state.items), "size");
  },
};

export function defineBlocks(): void {
  registerFieldMultilineInput();
  registerBranches();
  registerSettings();
  for (const category of CATEGORIES) {
    Blockly.Extensions.register(`category_${category.id}`, function (this: Blockly.Block) {
      if (this instanceof Blockly.BlockSvg) this.addClass(`category-${category.id}`);
    });
  }
  const blocks: object[] = [];
  for (const definition of DEFINITIONS.blocks.values()) {
    blocks.push(toBlockly(definition, false));
    if (definition.bodies?.some((body) => body.optional)) blocks.push(toBlockly(definition, true));
  }
  blocks.push(
    literal(NUMBER, "math", "number", { type: "field_number", name: "value", value: 0 }),
    literal(TEXT, "text", "text", { type: "field_input", name: "value", text: "" }),
    literal(BOOLEAN, "logic", "boolean", { type: "field_dropdown", name: "value", options: [["true", "true"], ["false", "false"]] }),
    literal(JSON_VALUE, "list", null, { type: "field_label_serializable", name: "value", text: "" }),
    {
      type: PYTHON,
      message0: "Python code at the top %1",
      args0: [{ type: "field_multilinetext", name: "code", text: "" }],
      style: "text",
      extensions: ["category_text"],
    },
    {
      type: SHARED,
      message0: "shared %1 starts at %2",
      args0: [
        { type: "field_input", name: "name", text: "name", spellcheck: false },
        { type: "input_value", name: "value" },
      ],
      inputsInline: true,
      style: "variable",
      extensions: ["category_variable"],
    }
  );
  Blockly.defineBlocksWithJsonArray(blocks);
  Blockly.Blocks[LIST] = LIST_BLOCK;
}
