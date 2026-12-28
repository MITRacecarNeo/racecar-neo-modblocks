import * as Blockly from "blockly/core";

import { BlockDefinition } from "../generator/types";
import { blockType, BOOLEAN, isField, NUMBER, SHARED, TEXT } from "./blocks";
import { defaultShadow } from "./convert";
import { CATEGORIES, DEFINITIONS } from "./definitions";

function entry(definition: BlockDefinition, showOptional: boolean): object {
  const inputs: Record<string, object> = {};
  for (const [name, input] of Object.entries(definition.inputs)) {
    const shadow = isField(input) ? undefined : defaultShadow(input);
    if (shadow) inputs[name] = { shadow };
  }
  return { kind: "block", type: blockType(definition.id, showOptional), inputs };
}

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
    }
    if (category.id === "logic") {
      for (const type of [NUMBER, TEXT, BOOLEAN]) blocks.push({ kind: "block", type });
      blocks.push({ kind: "block", type: SHARED, inputs: { value: { shadow: { type: NUMBER } } } });
    }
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
export const MAX_INSTANCES = { "event.start": 1, "event.update": 1, "event.update_slow": 1 };
