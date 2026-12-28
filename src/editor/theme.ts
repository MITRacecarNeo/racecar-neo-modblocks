import * as Blockly from "blockly/core";

import { categoryIcon } from "./blocks";
import { CATEGORIES } from "./definitions";

/** A block's outline shows against both the workspace and a block of the same category. */
function outline(fill: string, mode: "light" | "dark"): string {
  if (mode === "light") return "#231F20";
  return fill === "#E3E3EB" ? "#505166" : "#E3E3EB";
}

const COMPONENTS = {
  light: { background: "#FFFFFF", surface: "#E3E3EB", text: "#231F20", focus: "#A01936", scrollbar: "#505166" },
  dark: { background: "#2F2D38", surface: "#423F52", text: "#FFFFFF", focus: "#FFB84A", scrollbar: "#E3E3EB" },
};

function makeTheme(mode: "light" | "dark"): Blockly.Theme {
  const colors = COMPONENTS[mode];
  return Blockly.Theme.defineTheme(`racecar-neo-${mode}`, {
    name: `racecar-neo-${mode}`,
    base: Blockly.Themes.Zelos,
    startHats: true,
    blockStyles: Object.fromEntries(
      CATEGORIES.map((category) => [
        category.id,
        { colourPrimary: category.fill, colourSecondary: "#FFFFFF", colourTertiary: outline(category.fill, mode), hat: category.id === "event" ? "cap" : "" },
      ])
    ),
    categoryStyles: Object.fromEntries(CATEGORIES.map((category) => [category.id, { colour: category.fill }])),
    componentStyles: {
      workspaceBackgroundColour: colors.background,
      toolboxBackgroundColour: colors.surface,
      toolboxForegroundColour: colors.text,
      flyoutBackgroundColour: colors.surface,
      flyoutForegroundColour: colors.text,
      flyoutOpacity: 1,
      scrollbarColour: colors.scrollbar,
      insertionMarkerColour: colors.text,
      cursorColour: colors.focus,
      markerColour: colors.focus,
      selectedGlowColour: colors.focus,
    },
    fontStyle: { family: "Barlow, Arial, sans-serif", weight: "600", size: 12 },
  });
}

const THEMES = { light: makeTheme("light"), dark: makeTheme("dark") };

export function currentTheme(): Blockly.Theme {
  const setting = document.documentElement.dataset.theme;
  const dark = setting ? setting === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  return dark ? THEMES.dark : THEMES.light;
}

/** Text colors and toolbox icons per category, from the category definitions. */
export function addCategoryStyles(): void {
  const style = document.createElement("style");
  const shadow = `
      #workspace .blocklyShadow > .blocklyText,
      #workspace .blocklyShadow > g:not(.blocklyBlock, .blocklyInputField) text { fill: #231F20 !important; }
      .blocklyShadow > g:not(.blocklyBlock) image { filter: brightness(0); }`;
  style.textContent = CATEGORIES.map(
    (category) => `
      #workspace .category-${category.id} > .blocklyText,
      #workspace .category-${category.id} > g:not(.blocklyBlock, .blocklyInputField) text { fill: ${category.text} !important; }
      ${category.text === "#FFFFFF" ? "" : `.category-${category.id} > .blocklyDropdownField image { filter: brightness(0); }`}
      .toolbox-icon-${category.id} {
        background: ${category.fill} url("${categoryIcon(category, category.text)}") center / 16px no-repeat;
      }`
  )
    .concat(shadow)
    .join("\n");
  document.head.append(style);
}
