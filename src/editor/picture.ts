import * as Blockly from "blockly/core";

import { MARGIN } from "./convert";
import { LIGHT } from "./theme";

const SVG = "http://www.w3.org/2000/svg";
/** Pixels per workspace unit. */
const SCALE = 2;
// Browsers refuse a canvas past these sizes.
const MAX_SIDE = 16384;
const MAX_AREA = 128e6;

async function dataUrl(address: string): Promise<string> {
  const response = await fetch(address);
  if (!response.ok) throw new Error(`${address}: ${response.status}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The styles of the page, with the fonts inside: an SVG image cannot load files. */
async function pageStyles(): Promise<string> {
  const rules = Array.from(document.styleSheets).flatMap((sheet) =>
    Array.from(sheet.cssRules).map((rule) => ({ rule, base: sheet.href ?? document.baseURI }))
  );
  const styles = await Promise.all(
    rules.map(async ({ rule, base }) => {
      if (!(rule instanceof CSSFontFaceRule)) return rule.cssText;
      const [, address] = /url\("?([^")]+)"?\)/.exec(rule.style.getPropertyValue("src")) ?? [];
      if (!address) return "";
      const font = (name: string): string => rule.style.getPropertyValue(name);
      return `@font-face { font-family: ${font("font-family")}; font-weight: ${font("font-weight")};
        src: url("${await dataUrl(new URL(address, base).href)}"); }`;
    })
  );
  return styles.join("\n");
}

/** Every block on the workspace in the light theme, as an SVG that needs no other file. */
async function blocksSvg(workspace: Blockly.WorkspaceSvg): Promise<{ svg: SVGSVGElement; width: number; height: number }> {
  const theme = workspace.getTheme();
  workspace.setTheme(LIGHT);
  const blocks = workspace.getCanvas().cloneNode(true) as SVGGElement;
  const { left, top, right, bottom } = workspace.getBlocksBoundingBox();
  // The theme's text styles depend on the classes of this element.
  const classes = workspace.getInjectionDiv().getAttribute("class") ?? "";
  workspace.setTheme(theme);

  const width = Math.ceil(right - left + 2 * MARGIN);
  const height = Math.ceil(bottom - top + 2 * MARGIN);
  blocks.setAttribute("transform", `translate(${MARGIN - left}, ${MARGIN - top})`);
  for (const mark of Array.from(blocks.querySelectorAll(".blocklyPathSelected, .blocklyIconGroup"))) mark.remove();
  for (const block of Array.from(blocks.querySelectorAll(".blocklySelected"))) block.classList.remove("blocklySelected");

  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.dataset.theme = "light";
  const style = document.createElementNS(SVG, "style");
  style.textContent = await pageStyles();
  const background = document.createElementNS(SVG, "rect");
  background.setAttribute("width", "100%");
  background.setAttribute("height", "100%");
  background.setAttribute("fill", "#FFFFFF");
  const page = document.createElementNS(SVG, "g");
  page.id = "workspace";
  const injection = document.createElementNS(SVG, "g");
  injection.setAttribute("class", classes);
  injection.append(blocks);
  page.append(injection);
  svg.append(style, background, page);
  return { svg, width, height };
}

/** A PNG of every block on the workspace, also the ones out of view. */
export async function picture(workspace: Blockly.WorkspaceSvg): Promise<Blob> {
  const { svg, width, height } = await blocksSvg(workspace);
  const scale = Math.min(SCALE, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  svg.setAttribute("width", String(canvas.width));
  svg.setAttribute("height", String(canvas.height));

  const address = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    canvas.getContext("2d")?.drawImage(image, 0, 0);
  } finally {
    URL.revokeObjectURL(address);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The browser made no picture."))), "image/png");
  });
}
