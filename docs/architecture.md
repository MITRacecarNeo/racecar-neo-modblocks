# Architecture

## Overview

modblocks is a block-programming abstraction layer above racecar-neo-library.

```
block definitions ------------+
   |                          |
   v                          v
editor -> saved program -> generator -> .py -> racecar-neo-library -> simulator or car
```

The page in this repository is for testing only. A simulator or car app shows blocks to
students in its own page, with the editor bundle or an editor of its own. The shared parts are
therefore independent of any host: block definitions, saved program format, and generated
Python.

- Block rules: [block-standard.md](block-standard.md)
- File format: [program-format.md](program-format.md)
- Simulator, car, and host requirements: [integration.md](integration.md)

## Toolchain

| Part                       | Tool                |
| -------------------------- | ------------------- |
| Generator                  | TypeScript          |
| Editor and bundle          | TypeScript, Blockly, Vite |
| Generated Python checks    | pytest              |
| Editor checks              | pytest, Playwright, axe-core |

## Editor

`src/editor/editor.ts` is the editor inside an element of a page. The test page (`main.ts`) and
the bundle for host apps (`bundle.ts`, `converter.ts`) both use it. Vite copies Blockly's icons
and sounds into both builds, because Blockly takes them from its website by default.

`src/editor/blocks.ts` builds each Blockly block from its definition.
`src/editor/branches.ts` adds `else if` branches to the `if` block, with buttons that add and
remove them. `src/editor/settings.ts` shows and hides the settings behind the **+** button of a
block. A list with lists or waypoints in it shows each item on its own row; the saved program does
not hold this.
`src/editor/convert.ts` turns the workspace into a saved program and back. After
every edit, the editor runs the same validation and generator as the converter. The generator
also names the part of the program behind each line of Python, which leads from a line to its
block.
`src/editor/focus.ts` gives the keyboard focus back to a block after Blockly reorders the page.

**Open** takes saved programs and Python files. A Python file goes through `src/reader/`
in the page. The page then lists the code without a block, and each entry goes to the
block that holds the code. Stacks without a saved position are placed in columns: shared
variables and events, functions, and code at the top of the file.

**Export picture** copies the blocks into an SVG with the page's styles and fonts inside
(`src/editor/picture.ts`), and draws it as a PNG with 2 pixels per workspace unit. Very
large programs get fewer, because browsers limit the size of a canvas.

Some blocks exist only in the editor: number, text, true/false, and list values, and
`shared`, which holds an entry of `variables`. The saved program stores their
values, not these blocks.

## Components

| Module (path)              | Responsibility                            | Depends on       |
| -------------------------- | ----------------------------------------- | ---------------- |
| `src/definitions/`         | Blocks and support code, as JSON          |                  |
| `src/generator/validate.ts` | Problems in a saved program              | Definitions      |
| `src/generator/generate.ts` | Python from a valid program              | `validate.ts`    |
| `src/generator/lines.ts`   | Indent of Python text, without changes inside strings | |
| `src/reader/syntax.ts`     | Syntax tree of a Python file              | `@lezer/python`  |
| `src/reader/literal.ts`    | Values of numbers, text, and other literals | `syntax.ts`    |
| `src/reader/compare.ts`    | First difference in meaning of two syntax trees | `syntax.ts` |
| `src/reader/patterns.ts`   | Block definitions as syntax trees         | `syntax.ts`      |
| `src/reader/module.ts`     | Parts of a file: imports, variables, functions, and code at the top | `syntax.ts` |
| `src/reader/read.ts`       | Saved program from Python, and the list of code without a block; compares the result | `module.ts`, `patterns.ts`, generator |
| `src/editor/`              | Editor, its test page, and the bundle; blocks built from definitions | Generator, reader, Blockly |
| `src/editor/vite.bundle.config.mjs` | Bundle with its license notices and version | Vite       |
| `scripts/export_pictures.py` | Pictures of programs, saved from the test editor | `src/editor/`, Playwright |
| `scripts/build_overview.py` | README picture, from `docs/images/overview.html`, its images, and its example program | `export_pictures.py`, `src/cli.ts` |
| `src/cli.ts`               | `modblocks` converter command             | Generator        |
| `tests/cases/`             | Saved programs with their expected Python |                  |
| `tests/fake_car.py`        | Stand-in for `racecar_core` in tests      |                  |
| `tests/fake_sensors.py`    | Sensor readings and pictures that both fakes give | OpenCV   |
| `tests/fake_simulator.py`  | Stand-in for RacecarSim, over UDP         | racecar-neo-library |
| `scripts/run_simulator.py` | Lab D score of a saved program in RacecarSim | `src/cli.ts`, `run_program.py` |
| `scripts/run_program.py`   | Program start on chosen simulator ports   | racecar-neo-library |
| `config/pins.json`         | Library, simulator, and driver versions   |                  |

The generator reads no files and uses no Node.js features, so it can run in a
browser. Only `src/cli.ts` needs Node.js.

## Interfaces

| Interface           | Direction | Definition                                        |
| ------------------- | --------- | ------------------------------------------------- |
| racecar-neo-library | Consumed  | `library/racecar_core.py` in racecar-neo-library  |
