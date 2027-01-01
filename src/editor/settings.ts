/** Settings that a block shows after its + button is pressed. Hidden settings have their default. */

import * as Blockly from "blockly/core";

import { BlockDefinition, InputDefinition, InputValue } from "../generator/types";
import { signField, signImage } from "./branches";
import { CATEGORIES, DEFINITIONS } from "./definitions";

export type SettingsBlock = Blockly.BlockSvg & { more: boolean; showMore(more: boolean): void };

/** The mutator of blocks with settings behind the + button. */
export const SETTINGS = "settings";

const BUTTON = "more_button";
const [SHOW, HIDE] = ["More settings", "Reset and hide settings"];

/** Name of the row that holds a setting. */
export function settingRow(name: string): string {
  return `more_${name}`;
}

export function moreSettings(definition: BlockDefinition): [string, InputDefinition][] {
  return Object.entries(definition.inputs).filter(([, input]) => input.more);
}

/** True when a setting behind the + button differs from its default. */
export function hasMoreSettings(definition: BlockDefinition, values: Record<string, InputValue> = {}): boolean {
  return moreSettings(definition).some(([name, input]) => JSON.stringify(values[name] ?? null) !== JSON.stringify(input.default));
}

function settingsOf(block: Blockly.Block): [string, InputDefinition][] {
  return moreSettings(DEFINITIONS.blocks.get(block.type) as BlockDefinition);
}

function colorOf(block: Blockly.Block): string {
  const definition = DEFINITIONS.blocks.get(block.type);
  return CATEGORIES.find((entry) => entry.id === definition?.category)?.text ?? "";
}

class SettingsChange extends Blockly.Events.BlockChange {
  override run(forward: boolean): void {
    const block = this.blockId ? (this.getEventWorkspace_().getBlockById(this.blockId) as SettingsBlock | null) : null;
    block?.showMore(Boolean(forward ? this.newValue : this.oldValue));
  }
}

/** Gives each setting its default. A block in a setting goes beside this block; a plain value is deleted. */
function resetSettings(block: SettingsBlock): void {
  for (const [name, input] of settingsOf(block)) {
    if (block.getField(name)) {
      block.setFieldValue(String(input.default ?? ""), name);
      continue;
    }
    const child = block.getInputTargetBlock(name) as Blockly.BlockSvg | null;
    if (child && !child.isShadow() && child.type.startsWith("literal.")) child.dispose(false);
    else if (child && !child.isShadow()) {
      child.unplug();
      child.moveBy(block.width, 0);
    }
    block.getInputTargetBlock(name)?.setFieldValue(String(input.default), "value");
  }
}

/** Shows or hides the settings in one step that can be undone. */
function toggle(block: SettingsBlock): void {
  const group = Blockly.Events.getGroup();
  if (!group) Blockly.Events.setGroup(true);
  const before = block.more;
  if (before) resetSettings(block);
  block.showMore(!before);
  // Undo runs this event first, so the settings are visible again before their values return.
  Blockly.Events.fire(new SettingsChange(block, SETTINGS, null, before, block.more));
  Blockly.Events.setGroup(group);
}

const MUTATOR = {
  more: false,

  showMore(this: SettingsBlock, more: boolean): void {
    this.more = more;
    for (const [name] of settingsOf(this)) {
      for (const row of [name, settingRow(name)]) this.getInput(row)?.setVisible(more);
    }
    const field = this.getField(BUTTON) as Blockly.FieldImage;
    const text = more ? HIDE : SHOW;
    field.setValue(signImage(more ? "-" : "+", colorOf(this)));
    field.setAlt(text);
    field.setTooltip(text);
    if (this.rendered) field.recomputeAriaContext();
    if (this.rendered) this.queueRender();
  },

  saveExtraState(this: SettingsBlock): object | null {
    return this.more ? { more: true } : null;
  },

  loadExtraState(this: SettingsBlock, state: { more?: boolean }): void {
    this.showMore(state.more ?? false);
  },
};

function addButton(this: Blockly.Block): void {
  const block = this as SettingsBlock;
  const [first] = settingsOf(block);
  block.appendDummyInput(BUTTON).appendField(signField("+", SHOW, colorOf(block), (owner) => toggle(owner as SettingsBlock)), BUTTON);
  block.appendEndRowInput(`${BUTTON}_end`);
  if (first) {
    const top = block.getInput(first[0]) ? first[0] : settingRow(first[0]);
    for (const name of [BUTTON, `${BUTTON}_end`]) block.moveInputBefore(name, top);
  }
  // Blockly shows every input of a block that it expands.
  const collapse = block.setCollapsed;
  block.setCollapsed = function (this: SettingsBlock, collapsed: boolean): void {
    collapse.call(this, collapsed);
    if (!collapsed) this.showMore(this.more);
  };
  block.showMore(false);
}

export function registerSettings(): void {
  Blockly.Extensions.registerMutator(SETTINGS, MUTATOR, addButton);
}
