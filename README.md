# racecar-neo-modblocks

Block programming for RACECAR Neo. Connected blocks become a Python program that uses
racecar-neo-library.

![Overview of modblocks. Step 1, blocks: a program drives while button A is held, and stops with red LEDs when the lidar measures less than 50 cm. Step 2, exported Python: each racecar API call has the color of its block, such as rc.drive.set_speed_angle. Step 3, the same file in the simulator and on the car: "racecar sim program.py" next to a snapshot of the car between cones in the RACECAR Neo simulator, and "python3 program.py" next to a render of the RACECAR Neo car. Blocks cover rc.drive, rc.nav, rc.controller, rc.camera, rc.lidar, rc.physics, rc.slam, rc.vision, rc_utils, rc.display, rc.led, and rc.telemetry.](docs/images/overview.png)

## Table of Contents

- [Overview](#overview)
- [Setup](#setup)
- [Usage](#usage)
- [Tests](#tests)
- [Repository Layout](#repository-layout)
- [Architecture](#architecture)
- [License](#license)
- [Changelog](#changelog)

## Overview

Students connect visual blocks, and each block becomes Python. The result is a
Python program for the simulator or the car. The repository
holds the blocks, the converter to Python, and a test editor.

- Block rules: [docs/block-standard.md](docs/block-standard.md)
- Saved file format: [docs/program-format.md](docs/program-format.md)
- Simulator and car: [docs/integration.md](docs/integration.md)

Dependency: [racecar-neo-library](https://github.com/MITRacecarNeo/racecar-neo-library).

## Setup

Install Node.js 22.12 or later, Python 3.9 or later, and git. With the fnm version manager,
`fnm use` picks the version in `.node-version`.

```bash
git clone https://github.com/MITRacecarNeo/racecar-neo-modblocks.git
cd racecar-neo-modblocks
npm ci
npm run build
npm run build:editor
python -m venv .venv           # Linux and macOS: python3 -m venv .venv
source .venv/bin/activate      # Windows Git Bash: source .venv/Scripts/activate
python -m pip install -r requirements-dev.txt
python -m playwright install chromium-headless-shell
```

On Ubuntu, run `sudo apt install python3-venv` before these commands. On Linux, add
`--with-deps` to the last command. It installs the system packages that the browser needs.

## Usage

Test editor, opened in the browser:

```bash
npm run editor
```

Editor and converter for the page of another app, in `build/bundle/`. See
[docs/integration.md](docs/integration.md#editor-bundle).

```bash
npm run build:bundle
```

In Windows PowerShell, use `npm.cmd` in place of `npm` if running scripts is
disabled.

Sample programs are in `tests/cases/valid/`. Open one with **Open** in the test editor, or
convert it.

Converter:

```bash
node build/cli.js tests/cases/valid/line_follow.blocks.json -o program.py
node build/cli.js program.py -o program.blocks.json
```

Pictures of the blocks, each saved as a PNG next to its program:

```bash
python scripts/export_pictures.py program.blocks.json
```

**Export picture** in the test editor saves the same picture. Long comments and texts end
in `...`, as in the editor.

Lab D score of a saved program in the RACECAR Neo simulator (RacecarSim) on Windows, about two minutes:

```bash
python scripts/run_simulator.py path/to/RacecarSim.exe path/to/lab_d.blocks.json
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
| `config/`  | Library, simulator, and driver versions    |
| `tests/`   | Test suite; mirrors `src/`                 |
| `scripts/` | Checks, library download, pictures, and simulator scoring |
| `docs/`    | Block standard, file format, integration, architecture, changelog, test log, and pictures |

## Architecture

See [docs/architecture.md](docs/architecture.md).

## License

GNU General Public License v3.0. See [LICENSE](LICENSE). The RACECAR Neo logo and car render
are not covered by this license.

## Changelog

Latest entries; full history in [docs/changelog.md](docs/changelog.md).

### [0.4.0] - 2027-01-01

- Added: editor bundle for host apps, which works without internet.
- Added: blocks for waypoints and driving through them.
- Added: blocks for the Modules app's behaviors, checks, and actions, with a **+** button for more settings.
- Changed: the editor shows lists and waypoints inside a list below each other.
- Changed: setup steps for a new download and for Linux, and sample programs in the README.
- Fixed: the editor loaded its icons and sounds from a website.
- Fixed: a dropped block could lose the keyboard focus.

### [0.3.4] - 2026-12-31

- Added: `else if` branches on the `if` block.
- Added: optional arguments in block definitions.
- Added: blocks for the colors of AR markers.
- Added: overview picture.
- Added: GPL-3.0 license.
- Added: integration guide for the simulator, the car, and host apps.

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
