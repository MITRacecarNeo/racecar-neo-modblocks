# racecar-neo-modblocks

Modular block-programming standard and abstraction layer for RACECAR Neo, built
on the racecar-neo-library standard.

## Table of Contents

- [Overview](#overview)
- [Setup](#setup)
- [Usage](#usage)
- [Tests](#tests)
- [Repository Layout](#repository-layout)
- [Architecture](#architecture)
- [Changelog](#changelog)

## Overview

Students connect visual blocks, and each block maps to a Python function call.
The result is a Python program for the simulator or the car. The repository
holds the blocks, the converter to Python, and a test editor.

- Block rules: [docs/block-standard.md](docs/block-standard.md)
- Saved file format: [docs/program-format.md](docs/program-format.md)

Dependency: [racecar-neo-library](https://github.com/MITRacecarNeo/racecar-neo-library).

## Setup

Needs Node.js 22, Python 3.9 or later, and git. With the fnm version manager,
`fnm use` picks the version in `.node-version`.

```bash
npm ci
npm run build
npm run build:editor
python -m venv .venv
source .venv/bin/activate      # Windows Git Bash: source .venv/Scripts/activate
python -m pip install -r requirements-dev.txt
python -m playwright install chromium-headless-shell
```

## Usage

Test editor, opened in the browser:

```bash
npm run editor
```

In Windows PowerShell, use `npm.cmd` in place of `npm` if running scripts is
disabled.

Converter:

```bash
node build/cli.js program.blocks.json -o program.py
node build/cli.js program.py -o program.blocks.json
```

Pictures of the blocks, each saved as a PNG next to its program:

```bash
python scripts/export_pictures.py program.blocks.json other.py
```

**Export picture** in the test editor saves the same picture. Long comments and texts end
in `...`, as in the editor.

Lab D score of a saved program in RacecarSim on Windows, about two minutes:

```bash
python scripts/run_simulator.py path/to/RacecarSim.exe program.blocks.json
```

## Tests

```bash
python scripts/check.py
```

This builds, lints, type-checks, and tests. CI runs the same command. The first
run downloads the pinned library to `.deps/`.

## Repository Layout

| Path       | Contents                                   |
| ---------- | ------------------------------------------ |
| `src/`     | Source                                     |
| `config/`  | Configuration; no secrets                  |
| `tests/`   | Test suite; mirrors `src/`                 |
| `scripts/` | Setup, deploy, and one-off tooling         |
| `data/`    | Fixtures; raw data in `data/raw/` is ignored |
| `docs/`    | Architecture and changelog                 |

## Architecture

See [docs/architecture.md](docs/architecture.md).

## Changelog

Latest entries; full history in [docs/changelog.md](docs/changelog.md).

### [0.3.0] - 2026-12-28

- Added: **Export picture** in the test editor, and a command that saves pictures of many programs.
- Added: 18 blocks for code in the lab files, such as text with values, negative, and is not found.
- Added: **Open** for Python files in the test editor.
- Added: converter from Python files, exported or hand-written, to blocks. Code without a block stays Python and is listed.

### [0.2.0] - 2026-12-28

- Added: control blocks for max speed, slow update time, navigation, and map saving.
- Added: display blocks for the screen, dot matrix, LEDs, and telemetry.
- Added: data processing blocks for images, contours, depth, AR markers, and lidar.
- Added: comparison, math, variable, and list blocks.
- Added: gamepad and sensor blocks.
- Added: Lab D scoring in RacecarSim.
- Added: initial scaffold.
- Added: draft block standard.
- Added: test editor.
- Added: saved program format, Lab D blocks, and Python generator.
