import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

import { blocklyMedia, ROOT } from "./vite.shared.mjs";

const { version, license } = JSON.parse(readFileSync(`${ROOT}package.json`, "utf8"));
const { library } = JSON.parse(readFileSync(`${ROOT}config/pins.json`, "utf8"));

/** Packages with code or files in the bundle. The build fails when this list is wrong. */
const PACKAGES = [
  "@blockly/field-multilineinput",
  "@fontsource/barlow",
  "@lezer/common",
  "@lezer/highlight",
  "@lezer/lr",
  "@lezer/python",
  "blockly",
];

function notices() {
  return {
    name: "notices",
    generateBundle(_options, bundle) {
      const used = new Set();
      for (const file of Object.values(bundle)) {
        for (const id of [...Object.keys(file.modules ?? {}), ...(file.originalFileNames ?? [])]) {
          const name = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id.replace(/\\/g, "/"))?.[1];
          if (name) used.add(name);
        }
      }
      if ([...used].sort().join() !== PACKAGES.join()) this.error(`Packages in the bundle: ${[...used].sort().join(", ")}`);
      const parts = PACKAGES.map((name) => {
        const folder = `${ROOT}node_modules/${name}/`;
        const entry = JSON.parse(readFileSync(`${folder}package.json`, "utf8"));
        return `${name} ${entry.version} (${entry.license})\n\n${readFileSync(`${folder}LICENSE`, "utf8").trim()}\n`;
      });
      const own = `racecar-neo-modblocks ${version} (${license})\n\nSource: https://github.com/MITRacecarNeo/racecar-neo-modblocks\n\n${readFileSync(`${ROOT}LICENSE`, "utf8").trim()}\n`;
      const source = [own, ...parts].join(`\n${"-".repeat(80)}\n\n`);
      this.emitFile({ type: "asset", fileName: "LICENSES.txt", source });
      const about = { version, library: library.tag };
      this.emitFile({ type: "asset", fileName: "modblocks.json", source: `${JSON.stringify(about, null, 2)}\n` });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [blocklyMedia("./media/"), notices()],
  build: {
    outDir: "../../build/bundle",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    modulePreload: false,
    rollupOptions: {
      input: { converter: `${ROOT}src/editor/converter.ts`, editor: `${ROOT}src/editor/bundle.ts` },
      preserveEntrySignatures: "strict",
      output: { entryFileNames: "[name].js", chunkFileNames: "shared.js", assetFileNames: "[name][extname]" },
    },
  },
});
