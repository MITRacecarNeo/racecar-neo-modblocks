# Integration

How block programs run in the simulator and on the car, and what a host needs to
show its own block editor.

## Table of Contents

- [Execution Path](#execution-path)
- [Program Launch](#program-launch)
- [Library Calls](#library-calls)
- [Simulator and Car Differences](#simulator-and-car-differences)
- [Host Requirements](#host-requirements)
- [Editor Bundle](#editor-bundle)
- [Library Updates](#library-updates)

## Execution Path

```
                                             +-> simulation/ -> RacecarSim (UDP)
program.py -> racecar_core.create_racecar() -|
                                             +-> real/ ------> ROS 2 driver on the car
```

An exported program is one Python file. It imports only racecar-neo-library and, for
some image blocks, OpenCV. It never talks to the simulator or the driver directly.
The same file runs in both places without a change.

`create_racecar()` picks the version of the library. With the `-s` flag it loads
`simulation/`, and without the flag it loads `real/`.

## Program Launch

| Step          | Simulator                              | Car                                      |
| ------------- | -------------------------------------- | ---------------------------------------- |
| Needed first  | RacecarSim is open                     | Teleop runs and the gamepad is connected |
| Command       | `racecar sim <file>.py`                | `python3 <file>.py`                      |
| Library       | Installed by racecar-neo-installer     | Installed by the driver setup            |
| Program start | User program mode in RacecarSim        | **START**                                |
| Program stop  | Exit in RacecarSim                     | **BACK**, or **BACK** and **START** to exit |

- `racecar sim` runs `python3 <file>.py -s`. On Windows, run it in the WSL2 terminal.
- On the car, the program starts in default drive mode. `start()` runs after **START**.
  The car moves only while **RB** is held.

## Library Calls

Each block belongs to one of these groups:

| Group             | Python                                             | Example                 |
| ----------------- | -------------------------------------------------- | ----------------------- |
| Library function  | One call on `rc` or `rc_utils`                      | `drive.set`             |
| Library data      | A field or a tuple in the form that the library uses | `objects.name`, `contours.range` |
| Support code      | A short function that calls the library            | `steps.follow`, `slam.position` |
| Plain Python      | No library call                                    | `math.add`, `lists.append` |

- `api` in a block definition names the library functions that the block calls.
- OpenCV is used in two blocks, only to prepare an argument for the library: the gray
  image in `matrix.from_image` and the marker type in `markers.find`.
- `python.code` and `python.expression` hold code that the user wrote. It is not checked.
- `src/definitions/no_blocks.json` gives the reason for each library function without a
  block.

`tests/definitions/test_library_calls.py` compares every block with the pinned library:

- Each call exists in the shared class, in `simulation/`, and in `real/`, and all three
  accept its arguments.
- A block without a library function uses only plain Python.
- `support` is `car` only where the simulator's version warns or gives a fixed value.

Pass arguments by position. The two versions can give an argument different names, such as
`time` and `update_slow_time` in `set_update_slow_time`.

## Simulator and Car Differences

| Part                          | Simulator                              | Car                              |
| ----------------------------- | -------------------------------------- | -------------------------------- |
| `rc.nav`, `rc.slam`, `rc.vision` | Empty or fixed values, and one warning | Work                          |
| `rc.physics.get_rc_channels`  | Zeros                                  | Works                            |
| Time between slow updates     | Back to 1 s before each `start()`      | Kept until the program exits     |
| Telemetry graph               | Saved when the program ends            | Saved by `save telemetry graph`  |
| AR markers                    | 6x6                                    | 5x5 on printed courses           |

`start()` can run more than once while a program is open. Shared variables keep their
values, so set them again in `on start`. Step times and color ranges need tuning in each
place.

## Host Requirements

A simulator or car app that shows blocks to students uses the [editor
bundle](#editor-bundle), or builds its own editor from these parts:

| Part                        | Use                                                     |
| --------------------------- | ------------------------------------------------------- |
| `src/definitions/`          | Blocks, support code, categories, colors, and icons     |
| `src/generator/`            | Checks and Python export; runs in a browser or Node.js  |
| `src/reader/`               | Python files to blocks; optional                        |
| [program-format.md](program-format.md) | Saved programs, shared by all hosts          |
| `tests/cases/`              | Programs with their exact Python, to test another generator |

A host:

- saves programs in the shared format, and exports Python with the same bytes as
  `tests/cases/`
- refuses to run a program that has problems
- marks blocks whose `support` leaves it out
- runs the exported file with the commands in [Program Launch](#program-launch), and adds no
  other link to the simulator or the car

## Editor Bundle

`npm run build:bundle` writes the editor and the converter to `build/bundle/`. A host serves
this folder as it is. It needs no Node.js and no internet, and every path inside is relative.

| File             | Content                                                        |
| ---------------- | -------------------------------------------------------------- |
| `converter.js`   | Programs to Python and back, without the editor                |
| `editor.js`      | The editor, and everything in `converter.js`                   |
| `editor.css`     | Styles of the editor; the host page links it                   |
| `shared*.js`, `*.woff2`, `media/` | Files that the others load                    |
| `modblocks.json` | `version` of modblocks and tag of the `library`                |
| `LICENSES.txt`   | Licenses of modblocks and of the packages in the bundle        |

The scripts are JavaScript modules, so the server sends `.js` files as `text/javascript`.

```html
<link rel="stylesheet" href="modblocks/editor.css" />
<div id="blocks" style="height: 600px"></div>
<script type="module">
  import { createEditor } from "./modblocks/editor.js";

  const editor = createEditor(document.getElementById("blocks"), {
    onChange: ({ program, python, problems }) => { /* mark the program as changed */ },
  });
  const problems = editor.load(savedProgram);
</script>
```

### Converter

| Export               | Result                                                       |
| -------------------- | ------------------------------------------------------------ |
| `toPython(program)`  | `python`, or `null` with `problems`                          |
| `toBlocks(python)`   | `program`, or `null` with `problems`; `kept` lists the code without a block, `advice` the lines that may need a change |
| `version`, `library` | The values in `modblocks.json`                               |

### Editor

`createEditor(element, options)` fills an element that has a height. A page can hold more
than one editor.

| Option     | Values                                                                 |
| ---------- | ---------------------------------------------------------------------- |
| `readOnly` | `true` shows a program without a toolbox and without changes           |
| `theme`    | `"light"`, `"dark"`, or `"auto"`, the setting of the device (default)  |
| `onChange` | Runs with the state after each change by a person, not after a load    |

| Method                              | Result                                            |
| ----------------------------------- | ------------------------------------------------- |
| `load(program)`, `loadPython(python)` | Opens a program. Returns the problems of a file that cannot open, and then changes nothing |
| `getState()`                        | The state, described below                        |
| `clear()`, `hasBlocks()`            | Opens an empty program; true when a person would lose blocks |
| `undo()`, `redo()`                  |                                                   |
| `blockAtLine(line)`                 | Id of the block that wrote a line of the Python, counted from 1 |
| `showBlock(id)`                     | Moves to a block and selects it                   |
| `picture()`                         | PNG of every block                                |
| `setTheme(theme)`, `dispose()`      |                                                   |

| State      | Content                                                                |
| ---------- | ---------------------------------------------------------------------- |
| `program`  | The saved program. Blocks that are not connected to a stack are left out |
| `python`   | The Python to run, or `null` while there are problems                  |
| `preview`  | The Python to show, with `_____` in empty slots                        |
| `problems` | `message`, `code`, and `path`, with `blockId` and `blockName`          |
| `kept`, `advice` | Notes about the Python that was opened                           |

`toBlocks` and `loadPython` place the stacks in columns, because Python holds no positions.

## Library Updates

`config/pins.json` holds the library tag and commit that the blocks match. For a new
library version:

1. Change the tag and the commit in `config/pins.json`.
2. Change the library tag in `src/generator/definitions.ts` and in the saved test cases.
3. Delete `.deps/racecar-neo-library`. Then run `python scripts/fetch_library.py`.
4. Run `python scripts/check.py`. The tests name each function that is new, changed, or gone.
5. Add a block for each new function, or a reason in `src/definitions/no_blocks.json`.
