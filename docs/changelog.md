# Changelog

All notable changes to this project. Format: Keep a Changelog
(keepachangelog.com). Versioning: Semantic Versioning (semver.org).

## [Unreleased]

## [0.3.0] - 2026-12-28

### Added

- Test editor: **Export picture** saves all blocks as a PNG, in the light theme.
- `scripts/export_pictures.py`: pictures of many programs in one run.
- Converter from Python files, exported or hand-written, to saved programs: `src/reader/`.
- Saved program field `python`, and an editor block for it: code at the top of the file.
- List of the code that has no block, when a Python file becomes blocks.
- Test editor: **Open** for Python files, with a list of the code that has no block.
- Text blocks: text with values, text followed by text, repeated text, a value as text, and
  text items of a list. A block that prints several values.
- Math blocks: power, negative, and without decimals. A list block that repeats an item.
- Image and lidar blocks: is not found, image area, crop to an area, dot at a point, center of
  a contour, average distance over an angle, and closest point.
- Block that sets two variables from a joystick.
- Block `nothing` for Python `None`.
- Value blocks in the starting value of a shared variable.

### Changed

- `modblocks` converts in both directions. A `.py` file gives a saved program.
- `contours of` a color in a variable gives `BLUE[0], BLUE[1]`, so a color with a name works.
- `int` is a reserved name.
- The shared Lab D cases use placeholder step times that do not complete the course.
- Code in the `python` field can use `rc` and the library.
- Test editor: stacks of a file without positions no longer overlap.
- Lines inside a triple-quoted string keep their indent in generated Python.
- `for each` goes through a copy of the list. A stack that adds items to the list ends.

## [0.2.0] - 2026-12-28

### Added

- Initial scaffold: `src/`, `config/`, `tests/`, `scripts/`, `data/`, `docs/`.
- Draft block standard: `docs/block-standard.md`.
- Saved program format, version 1: `docs/program-format.md`.
- Block definitions for Lab D: `src/definitions/`.
- Python generator and `modblocks` converter command.
- Shared test cases, fake car, and checks against racecar-neo-library `v0.9.3-bot`.
- Test editor in the browser: build, open, save, and export Lab D programs.
- Block categories with colors and icons: `src/definitions/categories.json`.
- Tests of generated programs on the real library, against a fake simulator.
- `scripts/run_simulator.py`: grades a saved Lab D program in RacecarSim.
- Gamepad and sensor blocks: camera, lidar, motion, power, and map readings.
- Comparison, math, variable, and list blocks, and a block that sets speed and angle.
- Lab D zigzag with a queue built from list blocks: `tests/cases/valid/lab_d_queue.blocks.json`.
- Editor categories Logic, Math, Variables, Lists, and Text and code, in place of Logic and values.
- Data processing blocks: image, contour, depth, AR marker, and lidar functions of `racecar_utils`.
- Display blocks: screen, dot matrix, LEDs, and telemetry.
- Control blocks: max speed, slow update time, navigation, and map saving.
- `src/definitions/no_blocks.json`: library functions without a block, with reasons.
- CI on Python 3.9 and 3.12, running `scripts/check.py`.
