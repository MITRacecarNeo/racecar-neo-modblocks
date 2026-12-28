# Architecture

## Overview

modblocks is a block-programming abstraction layer above racecar-neo-library.

```
block definitions ------------+
   |                          |
   v                          v
editor -> saved program -> generator -> .py -> racecar-neo-library -> simulator or car
```

The editor in this repository is for testing only. The simulator and the driver
each show students their own version of the editor, built in their own framework.
The shared parts are therefore independent of any host: block definitions, saved
program format, and generated Python. Block rules:
[block-standard.md](block-standard.md). File format:
[program-format.md](program-format.md).

## Toolchain

| Part                       | Tool                |
| -------------------------- | ------------------- |
| Generator                  | TypeScript          |
| Test editor (not built)    | TypeScript, Blockly |
| Generated Python checks    | pytest              |

## Components

| Module (path)              | Responsibility                            | Depends on       |
| -------------------------- | ----------------------------------------- | ---------------- |
| `src/definitions/`         | Blocks and helper code, as JSON           |                  |
| `src/generator/validate.ts` | Problems in a saved program              | Definitions      |
| `src/generator/generate.ts` | Python from a valid program              | `validate.ts`    |
| `src/cli.ts`               | `modblocks` converter command             | Generator        |
| `tests/cases/`             | Saved programs with their expected Python |                  |
| `tests/fake_car.py`        | Stand-in for `racecar_core` in tests      |                  |
| `config/pins.json`         | Library, simulator, and driver versions   |                  |

The generator reads no files and uses no Node.js features, so it can run in a
browser. Only `src/cli.ts` needs Node.js.

## Interfaces

| Interface           | Direction | Definition                                        |
| ------------------- | --------- | ------------------------------------------------- |
| racecar-neo-library | Consumed  | `library/racecar_core.py` in racecar-neo-library  |
