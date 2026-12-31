import { BlockDefinition, Definitions, HelperDefinition } from "./types";

/** racecar-neo-library tag that new programs are made for. */
export const LIBRARY = "v0.9.4-bot";

export function buildDefinitions(blocks: BlockDefinition[], helpers: HelperDefinition[]): Definitions {
  const result: Definitions = { blocks: new Map(), helpers: new Map() };
  for (const helper of helpers) result.helpers.set(helper.name, helper);
  for (const block of blocks) {
    if (result.blocks.has(block.id)) throw new Error(`Block "${block.id}" is defined twice.`);
    for (const name of block.helpers ?? []) {
      if (!result.helpers.has(name)) throw new Error(`Block "${block.id}" needs unknown helper "${name}".`);
    }
    result.blocks.set(block.id, block);
  }
  return result;
}
