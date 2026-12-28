#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

import { buildDefinitions } from "./generator/definitions";
import { generate, ProgramError } from "./generator/generate";
import { BlockDefinition, Definitions, HelperDefinition } from "./generator/types";

const USAGE = `Usage: modblocks <program.blocks.json> [-o <file.py>] [--allow-empty]

Converts a saved block program to Python.

  -o <file.py>    Write to a file instead of the terminal
  --allow-empty   Write empty slots as _____
  -h, --help      Show this help`;

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
}

function loadDefinitions(): Definitions {
  const folder = join(__dirname, "..", "src", "definitions");
  const blocks = readdirSync(folder)
    .filter((name) => name.endsWith(".json") && !["categories.json", "helpers.json", "no_blocks.json"].includes(name))
    .sort()
    .flatMap((name) => readJson(join(folder, name)) as BlockDefinition[]);
  return buildDefinitions(blocks, readJson(join(folder, "helpers.json")) as HelperDefinition[]);
}

/** Exit codes: 0 converted, 1 the program or a file has a problem, 2 wrong usage. */
function main(args: string[]): number {
  let input: string | undefined;
  let output: string | undefined;
  let allowEmpty = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      return 0;
    }
    if (arg === "--allow-empty") allowEmpty = true;
    else if (arg === "-o" && args[i + 1] !== undefined) output = args[++i];
    else if (!arg.startsWith("-") && input === undefined) input = arg;
    else {
      console.error(USAGE);
      return 2;
    }
  }
  if (input === undefined) {
    console.error(USAGE);
    return 2;
  }
  try {
    const python = generate(readJson(input), loadDefinitions(), { allowEmpty });
    if (output === undefined) process.stdout.write(python);
    else writeFileSync(output, python);
    return 0;
  } catch (error) {
    if (error instanceof ProgramError) {
      for (const problem of error.problems) console.error(`${problem.path}: ${problem.message} [${problem.code}]`);
    } else {
      console.error(`${input}: ${(error as Error).message}`);
    }
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
