# Program Format

A saved block program is one JSON file, named `<name>.blocks.json`. The format
does not depend on any editor. Format version: 1.

## Table of Contents

- [File Fields](#file-fields)
- [Blocks](#blocks)
- [Input Values](#input-values)
- [Names](#names)
- [Problems](#problems)
- [Python to Blocks](#python-to-blocks)
- [Shared Test Cases](#shared-test-cases)

## File Fields

```json
{
  "format": "racecar-neo-modblocks",
  "version": 1,
  "library": "v0.9.4-bot",
  "python": "import math",
  "variables": [{"name": "count", "value": 0}],
  "program": {
    "start": [],
    "update": [],
    "update_slow": [],
    "functions": [{"name": "drive_zigzag", "body": []}]
  },
  "layout": {"start": {"x": 0, "y": 0}}
}
```

| Field                 | Required | Meaning                                            |
| --------------------- | -------- | -------------------------------------------------- |
| `format`, `version`   | Yes      | Identify the format; other versions are refused    |
| `library`             | Yes      | racecar-neo-library tag the program was made for   |
| `python`              | No       | Code written at the top of the file, for code that has no block |
| `variables`           | Yes      | Variables shared by every stack, with starting values |
| `program.start`       | Yes      | Stack for `start()`                                |
| `program.update`      | Yes      | Stack for `update()`                               |
| `program.update_slow` | No       | Stack for `update_slow()`                          |
| `program.functions`   | Yes      | Named stacks, in the order they are written        |
| `layout`              | No       | Stack positions in the editor; no effect on Python |

Unknown fields are refused.

`layout` keys are `python`, `start`, `update`, `update_slow`, `functions.<name>`, and
`variables.<name>`.

## Blocks

A stack is a list of blocks:

```json
{
  "block": "logic.if",
  "inputs": {"condition": {"block": "controller.was_pressed", "inputs": {"button": "A"}}},
  "bodies": {"do": [{"block": "drive.stop"}], "else": []}
}
```

`block` is an id from `src/definitions/`. `inputs` holds every input the
definition names. `bodies` holds the stacks inside a container.

An `else if` branch has no field of its own. It is an `else` stack that holds only another
`logic.if`, and becomes `elif`:

```json
{
  "block": "logic.if",
  "inputs": {"condition": true},
  "bodies": {
    "do": [],
    "else": [{"block": "logic.if", "inputs": {"condition": false}, "bodies": {"do": []}}]
  }
}
```

An `else` stack with a comment or a second block keeps its `else` line.

Three blocks hold what other blocks cannot express:

| Block               | Content                                  |
| ------------------- | ---------------------------------------- |
| `python.code`       | One or more lines of Python              |
| `python.expression` | One line of Python that gives a value    |
| `python.comment`    | Comment text                             |

The generator copies this code without checking it. A line that starts inside a
triple-quoted string is not indented, so the string stays the same.

The generator writes the import of the library and the line that makes `rc` below the
`python` field. It leaves out each of these lines that `python` already has.

## Input Values

| JSON                  | Meaning                                    |
| --------------------- | ------------------------------------------ |
| Number, true or false, text | Literal value                        |
| `[r, g, b]`           | Color, for a `color` input                 |
| List                  | List of values or value blocks, for a `list` or `any` input |
| Object with `block`   | Value block                                |
| `null`                | Empty slot                                 |

A program with an empty slot is refused, unless `--allow-empty` is given. The
slot is then written as `_____`, as in the lab files.

## Names

- A name uses ASCII letters, digits, and underscores.
- Python keywords, `rc`, `start`, `update`, `update_slow`, and the Python functions
  that blocks call, such as `round`, are reserved.
- A support code name such as `queue` is reserved only in a program with a block that uses
  that code. `modules` is reserved only in a program with a Modules block.
- A variable belongs to its stack unless `variables` lists it.
- A starting value can hold value blocks. It uses only variables listed above it, and no
  block that needs support code.
- A function cannot run itself, directly or through other functions.

## Problems

A refused program gives a list of problems. Each has a location, a message, and a
code:

```
program.update[0].inputs.speed: Enter a number from -1 to 1. [out_of_range]
```

Codes: `bad_choice`, `bad_connection`, `bad_format`, `bad_library`, `bad_name`,
`bad_type`, `bad_value`, `bad_version`, `duplicate_name`, `empty_slot`,
`function_loop`, `missing_block`, `missing_body`, `missing_input`, `out_of_range`, `reserved_name`,
`unknown_block`, `unknown_field`, `unknown_function`, `unknown_variable`,
`wrong_stack`.

Limits apply to literal numbers only. A variable's value is not known until the
program runs.

## Python to Blocks

The converter also turns a Python file into a saved program:

```bash
node build/cli.js program.py -o program.blocks.json
```

It accepts files that the generator wrote and hand-written programs with the same
structure:

- The line `rc = racecar_core.create_racecar()`
- Shared variables that get a value above the functions, or at the start of `start`. In the
  second case the starting value is `nothing`.
- The functions `start` and `update`
- The lines `rc.set_start_update(start, update)` and `rc.go()`

It then generates Python from the new program and compares its meaning with the original.
A variable or function whose meaning would change stays Python code.

Code that has no block is kept, and listed on the error stream:

```
Python code without a block:
line 6: import math
lines 15-16: while x < 3:
```

The new program can differ from the original in ways that do not change what it does:

- Spacing, quotes, type hints, `pass`, docstrings of functions, and number spelling, such
  as `0.0` for `0`
- A comment at the end of a line moves above that line. A comment between functions moves to
  the top of the file, and a comment directly above a function moves into it.
- Section banners made of `#` lines are dropped.
- Arguments that the library fills in are written out, such as the color in
  `draw_contour(image, contour)`.
- `find_contours(image, *BLUE)` becomes `find_contours(image, BLUE[0], BLUE[1])`.
- An f-string uses double quotes where it can. One with a format, such as `{speed:.2f}`,
  stays Python code.
- A `for` loop over a list goes through a copy of the list. A loop that changes its own
  list stays Python code.

Other rules:

- Code inside a stack that has no block goes into a `python.code` or
  `python.expression` block.
- Other code outside the functions goes into `python`, at the top of the file. This also
  holds functions with inputs, and classes.
- Everything that this code needs to run goes there too, such as a shared variable or the
  line that makes `rc`.
- A function that sets a shared variable without a `global` line makes a new variable with
  the same name. The shared variable then goes into `python`, and the converter writes
  advice with the code `local_name`.
- Code after `rc.go()`, and other arguments of `rc.set_start_update`, are refused with the
  code `no_block`.
- `start`, `update`, and `update_slow` cannot run while the file loads. A file where code
  outside the functions needs one of them is refused with the code `no_block`.
- The file does not hold `layout`, so the editor places the stacks.
- A file that is not Python is refused with the code `bad_python`. For a bracket that
  never closes, the line is the one with the bracket.
- A file without one of the required lines is refused with the code `missing_line`.

## Shared Test Cases

`tests/cases/` pairs saved programs with their exact Python. Any other
implementation of the generator must give the same bytes.

| Folder         | Conversion                       |
| -------------- | -------------------------------- |
| `valid/`       | Default                          |
| `empty_slots/` | Refused, or with `--allow-empty` |
