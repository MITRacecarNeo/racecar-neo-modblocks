// Converts JSON lines from the input with the blocks in optional_blocks.json added:
// a text is Python, and an object is a saved program.
const { readdirSync, readFileSync } = require("fs");
const { join } = require("path");

const root = join(__dirname, "..");
const { buildDefinitions, LIBRARY } = require(join(root, "build", "generator", "definitions"));
const { generate } = require(join(root, "build", "generator", "generate"));
const { readPython } = require(join(root, "build", "reader", "read"));

const folder = join(root, "src", "definitions");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const blocks = readdirSync(folder)
  .filter((name) => !["categories.json", "helpers.json", "no_blocks.json"].includes(name))
  .flatMap((name) => json(join(folder, name)));
const definitions = buildDefinitions([...blocks, ...json(join(__dirname, "optional_blocks.json"))], json(join(folder, "helpers.json")));

const results = readFileSync(0, "utf8")
  .split("\n")
  .filter((line) => line)
  .map((line) => {
    const value = JSON.parse(line);
    return typeof value === "string" ? readPython(value, definitions, LIBRARY).program : generate(value, definitions, { allowEmpty: true });
  });
console.log(JSON.stringify(results));
