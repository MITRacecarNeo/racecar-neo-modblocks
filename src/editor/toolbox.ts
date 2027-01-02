import * as Blockly from "blockly/core";

import { BlockDefinition, InputValue } from "../generator/types";
import { blockType, BOOLEAN, isField, NO_CHOICE, NUMBER, PYTHON, SHARED, TEXT } from "./blocks";
import { joinedBody } from "./branches";
import { defaultShadow, listState } from "./convert";
import { CATEGORIES, DEFINITIONS } from "./definitions";

function entry(definition: BlockDefinition, showOptional: boolean, branches = 0): object {
  const inputs: Record<string, object> = {};
  const fields: Record<string, string> = {};
  for (const [name, input] of Object.entries(definition.inputs)) {
    if (["variable", "choice"].includes(input.type) && input.default !== undefined) fields[name] = (input.default ?? NO_CHOICE) as string;
    const shadow = isField(input) ? undefined : defaultShadow(input);
    if (shadow) inputs[name] = { shadow };
    else if (Array.isArray(input.default)) inputs[name] = { block: listState(input.default as InputValue[], input.items) };
  }
  return { kind: "block", type: blockType(definition.id, showOptional), fields, inputs, ...(branches > 0 ? { extraState: { branches } } : {}) };
}

/** Blocks without a definition, at the top of their category. */
const EDITOR_BLOCKS: Record<string, object[]> = {
  logic: [{ kind: "block", type: BOOLEAN }],
  math: [{ kind: "block", type: NUMBER }],
  variable: [{ kind: "block", type: SHARED, inputs: { value: { shadow: { type: NUMBER } } } }],
  list: [listState([]), listState([0, 0, 0])].map((state) => ({ kind: "block", ...state })),
  text: [TEXT, PYTHON].map((type) => ({ kind: "block", type })),
};

export function toolbox(): Blockly.utils.toolbox.ToolboxDefinition {
  const contents = CATEGORIES.map((category) => {
    const blocks: object[] = [];
    let group: string | undefined;
    for (const definition of DEFINITIONS.blocks.values()) {
      if (definition.category !== category.id) continue;
      if (definition.group && definition.group !== group) {
        group = definition.group;
        blocks.push({ kind: "label", text: group });
      }
      blocks.push(entry(definition, false));
      if (definition.bodies?.some((body) => body.optional)) blocks.push(entry(definition, true));
      if (joinedBody(definition)) blocks.push(entry(definition, true, 1));
    }
    blocks.unshift(...(EDITOR_BLOCKS[category.id] ?? []));
    return {
      kind: "category",
      name: category.label,
      categorystyle: category.id,
      cssConfig: { icon: `toolbox-icon toolbox-icon-${category.id}` },
      contents: blocks,
    };
  });
  return { kind: "categoryToolbox", contents } as Blockly.utils.toolbox.ToolboxDefinition;
}

/** Blocks a program can hold only once. */
export const MAX_INSTANCES = { "event.start": 1, "event.update": 1, "event.update_slow": 1, [PYTHON]: 1 };
