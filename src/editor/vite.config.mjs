import { defineConfig } from "vite";

import { blocklyMedia } from "./vite.shared.mjs";

export default defineConfig({
  base: "./",
  plugins: [blocklyMedia("../media/")],
  build: { outDir: "../../build/editor", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
