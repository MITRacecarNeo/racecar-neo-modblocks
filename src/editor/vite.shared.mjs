import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FOLDER = `${ROOT}node_modules/blockly/media/`;

/** Blockly's icons and sounds, as files of the build. media is their folder, seen from the script. */
export function blocklyMedia(media) {
  return {
    name: "blockly-media",
    config: (_config, { command }) => ({
      define: { MEDIA: JSON.stringify(command === "serve" ? "/media/" : media) },
    }),
    configureServer(server) {
      server.middlewares.use("/media/", (request, response, next) => {
        const name = decodeURIComponent((request.url ?? "").split(/[/?]/)[1] ?? "");
        if (!readdirSync(FOLDER).includes(name)) return next();
        if (name.endsWith(".svg")) response.setHeader("Content-Type", "image/svg+xml");
        response.end(readFileSync(FOLDER + name));
      });
    },
    generateBundle() {
      for (const name of readdirSync(FOLDER)) {
        this.emitFile({ type: "asset", fileName: `media/${name}`, source: readFileSync(FOLDER + name) });
      }
    },
  };
}
