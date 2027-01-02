/** Extra branches in one block, such as else if, with buttons that add and remove them. */

import * as Blockly from "blockly/core";

import { BlockDefinition, BodyDefinition } from "../generator/types";
import { bodyInput, definitionId } from "./blocks";
import { CATEGORIES, DEFINITIONS } from "./definitions";

export type BranchBlock = Blockly.Block & { branches: number; setBranches(branches: number): void };

/** Name of an input in an extra branch. */
export function branchInput(branch: number, name: string): string {
  return `branch${branch}_${name}`;
}

/** The optional stack that becomes a branch when it holds only another block of the same kind. */
export function joinedBody(definition: BlockDefinition): BodyDefinition | undefined {
  return definition.bodies?.find((body) => body.joined);
}

export function signImage(sign: "+" | "-", color: string): string {
  const line = sign === "+" ? "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" : "M4 10h16v4H4z";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="${line}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A button on a block. It does nothing in the toolbox. */
export function signField(sign: "+" | "-", text: string, color: string, action: (block: Blockly.Block) => void): Blockly.FieldImage {
  const field = new Blockly.FieldImage(signImage(sign, color), 16, 16, text, () => {
    const block = field.getSourceBlock() as Blockly.Block;
    if (!block.isInFlyout) action(block);
  });
  field.setTooltip(text);
  return field;
}

/** The parts of a definition that its branches are built from. */
function branchParts(block: Blockly.Block) {
  const definition = DEFINITIONS.blocks.get(definitionId(block.type)) as BlockDefinition;
  const [first, last] = [definition.bodies?.[0], joinedBody(definition)] as [BodyDefinition, BodyDefinition];
  const [label = "", value = ""] = (last.joined?.label ?? "").split(/[{}]/);
  const color = CATEGORIES.find((entry) => entry.id === definition.category)?.text ?? "";
  const type = definition.inputs[value]?.type ?? null;
  return { stack: bodyInput(first.name), end: `label_${last.name}`, label: label.trim(), value, type, color };
}

/** Blockly moves its own mutation event ahead of block moves, so undo would lose the blocks of a removed branch. */
class BranchChange extends Blockly.Events.BlockChange {
  override run(forward: boolean): void {
    const block = this.blockId ? (this.getEventWorkspace_().getBlockById(this.blockId) as BranchBlock | null) : null;
    if (!block) return;
    const before = block.branches;
    block.setBranches(Number(forward ? this.newValue : this.oldValue));
    // Listeners need it. Blockly does not record events during undo.
    Blockly.Events.fire(new BranchChange(block, "branches", null, before, block.branches));
  }
}

/** Changes the branches in one step that can be undone. */
function changeBranches(block: BranchBlock, change: () => void): void {
  const group = Blockly.Events.getGroup();
  if (!group) Blockly.Events.setGroup(true);
  const before = block.branches;
  change();
  Blockly.Events.fire(new BranchChange(block, "branches", null, before, block.branches));
  Blockly.Events.setGroup(group);
}

/** Puts the blocks of the branch beside this block, and moves the later branches up. */
function removeBranch(block: BranchBlock, branch: number): void {
  const { stack, value } = branchParts(block);
  changeBranches(block, () => {
    for (const name of [value, stack]) {
      const child = block.getInputTargetBlock(branchInput(branch, name)) as Blockly.BlockSvg | null;
      child?.unplug();
      child?.moveBy((block as unknown as Blockly.BlockSvg).width, 0);
      for (let next = branch + 1; next < block.branches; next++) {
        const moved = block.getInputTargetBlock(branchInput(next, name));
        const connection = moved?.outputConnection ?? moved?.previousConnection;
        if (connection) block.getInput(branchInput(next - 1, name))?.connection?.connect(connection);
      }
    }
    block.setBranches(block.branches - 1);
  });
}

const MUTATOR = {
  branches: 0,

  setBranches(this: BranchBlock, branches: number): void {
    const { stack, end, label, value, type, color } = branchParts(this);
    while (this.branches > branches) {
      this.branches--;
      for (const name of [value, "remove", stack]) this.removeInput(branchInput(this.branches, name));
    }
    while (this.branches < branches) {
      const branch = this.branches++;
      this.appendValueInput(branchInput(branch, value)).setCheck(type).appendField(label);
      const remove = signField("-", `Remove ${label}`, color, (block) => removeBranch(block as BranchBlock, branch));
      this.appendDummyInput(branchInput(branch, "remove")).appendField(remove);
      this.appendStatementInput(branchInput(branch, stack));
      if (!this.getInput(end)) continue;
      for (const name of [value, "remove", stack]) this.moveInputBefore(branchInput(branch, name), end);
    }
  },

  saveExtraState(this: BranchBlock): object | null {
    return this.branches > 0 ? { branches: this.branches } : null;
  },

  loadExtraState(this: BranchBlock, state: { branches?: number }): void {
    this.setBranches(state.branches ?? 0);
  },
};

function addButton(this: Blockly.Block): void {
  const { stack, label, color } = branchParts(this);
  const add = signField("+", `Add ${label}`, color, (owner) => {
    const block = owner as BranchBlock;
    changeBranches(block, () => block.setBranches(block.branches + 1));
  });
  this.appendDummyInput("add").appendField(add);
  this.moveInputBefore("add", stack);
}

/** The mutator that blocks with a joined stack name in their JSON. */
export const BRANCHES = "branches";

export function registerBranches(): void {
  Blockly.Extensions.registerMutator(BRANCHES, MUTATOR, addButton);
}
