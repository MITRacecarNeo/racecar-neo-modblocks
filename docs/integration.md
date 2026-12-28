# Integration

How block programs run in the simulator and on the car, and what a host needs to
show its own block editor.

## Table of Contents

- [Execution Path](#execution-path)
- [Program Launch](#program-launch)
- [Library Calls](#library-calls)
- [Simulator and Car Differences](#simulator-and-car-differences)
- [Host Requirements](#host-requirements)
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

The editor in this repository is a test tool. A simulator or car app that shows blocks to
students builds its own editor from these parts:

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

## Library Updates

`config/pins.json` holds the library tag and commit that the blocks match. For a new
library version:

1. Change the tag and the commit in `config/pins.json`.
2. Change the library tag in `src/generator/definitions.ts` and in the saved test cases.
3. Delete `.deps/racecar-neo-library`. Then run `python scripts/fetch_library.py`.
4. Run `python scripts/check.py`. The tests name each function that is new, changed, or gone.
5. Add a block for each new function, or a reason in `src/definitions/no_blocks.json`.
