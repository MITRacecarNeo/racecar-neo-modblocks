#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

import { buildDefinitions, LIBRARY } from "./generator/definitions";
import { generate, ProgramError } from "./generator/generate";
import { BlockDefinition, Definitions, HelperDefinition } from "./generator/types";
import { readPython } from "./reader/read";
import { PythonError } from "./reader/syntax";

const USAGE = `Usage: modblocks <program.blocks.json | program.py> [-o <file>] [--allow-empty]

Converts a saved block program to Python, or Python to a block program.

  -o <file>       Write to a file instead of the terminal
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

/** The list of kept code goes to the error stream, so that the program can go to a file. */
function convertPython(input: string, definitions: Definitions): string {
  const { program, kept, advice } = readPython(readFileSync(input, "utf8"), definitions, LIBRARY);
  for (const { path, message, code } of advice) console.error(`${path}: ${message} [${code}]`);
  if (kept.length > 0) console.error("Python code without a block:");
  for (const { line, lastLine, text } of kept) {
    console.error(`${lastLine > line ? `lines ${line}-${lastLine}` : `line ${line}`}: ${text}`);
  }
  return `${JSON.stringify(program, null, 2)}\n`;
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
    const definitions = loadDefinitions();
    const result = input.endsWith(".py") ? convertPython(input, definitions) : generate(readJson(input), definitions, { allowEmpty });
    if (output === undefined) process.stdout.write(result);
    else writeFileSync(output, result);
    return 0;
  } catch (error) {
    if (error instanceof ProgramError || error instanceof PythonError) {
      for (const problem of error.problems) console.error(`${problem.path}: ${problem.message} [${problem.code}]`);
    } else {
      console.error(`${input}: ${(error as Error).message}`);
    }
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
