import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { outDir: "../../build/editor", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
