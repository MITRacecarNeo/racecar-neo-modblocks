/** Programs to Python and back, without the editor. The first entry file of the bundle. */

import { version } from "../../package.json";
import { LIBRARY } from "../generator/definitions";
import { generate, ProgramError } from "../generator/generate";
import { Problem, Program } from "../generator/types";
import { KeptCode, readPython } from "../reader/read";
import { PythonError } from "../reader/syntax";
import { DEFINITIONS } from "./definitions";

/** racecar-neo-library tag that new programs are made for. */
export const library = LIBRARY;
export { version };

export interface PythonResult {
  /** null when the program has problems. */
  python: string | null;
  problems: Problem[];
}

export interface BlocksResult {
  /** null when the Python cannot become blocks. */
  program: Program | null;
  problems: Problem[];
  /** Code that stays Python inside the program. */
  kept: KeptCode[];
  /** Lines that a student may have meant in another way. */
  advice: Problem[];
}

export function toPython(program: unknown): PythonResult {
  try {
    return { python: generate(program, DEFINITIONS), problems: [] };
  } catch (error) {
    if (!(error instanceof ProgramError)) throw error;
    return { python: null, problems: error.problems };
  }
}

export function toBlocks(python: string): BlocksResult {
  try {
    return { ...readPython(python, DEFINITIONS, LIBRARY), problems: [] };
  } catch (error) {
    if (!(error instanceof PythonError)) throw error;
    return { program: null, problems: error.problems, kept: [], advice: [] };
  }
}
