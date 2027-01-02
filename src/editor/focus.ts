/** Keyboard focus of blocks that Blockly moves within the page. */

import * as Blockly from "blockly/core";

/**
 * Two functions of Blockly move elements in the next frame, to draw one above the others. A moved
 * element loses the focus, such as a block that was dropped before this frame.
 */
function keepFocusAfter<T extends unknown[]>(move: (...args: T) => void): (...args: T) => void {
  return function (this: unknown, ...args: T): void {
    let focused: Blockly.IFocusableNode | null = null;
    // Frame callbacks run in the order of their requests: one before Blockly's, and one after it.
    requestAnimationFrame(() => (focused = Blockly.getFocusManager().getFocusedNode()));
    move.apply(this, args);
    requestAnimationFrame(() => {
      if (focused && document.activeElement === document.body) Blockly.getFocusManager().focusNode(focused);
    });
  };
}

export function keepFocus(): void {
  const connection = Blockly.RenderedConnection.prototype;
  connection.highlight = keepFocusAfter(connection.highlight);
  const block = Blockly.BlockSvg.prototype;
  block.moveSvgRootToFront = keepFocusAfter(block.moveSvgRootToFront);
}
