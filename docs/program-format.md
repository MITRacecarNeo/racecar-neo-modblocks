# Program Format

A saved block program is one JSON file, named `<name>.blocks.json`. The format
does not depend on any editor. Format version: 1.

## Table of Contents

- [File Fields](#file-fields)
- [Blocks](#blocks)
- [Input Values](#input-values)
- [Names](#names)
- [Problems](#problems)
- [Shared Test Cases](#shared-test-cases)

## File Fields

```json
{
  "format": "racecar-neo-modblocks",
  "version": 1,
  "library": "v0.9.3-bot",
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
| `variables`           | Yes      | Variables shared by every stack, with start values |
| `program.start`       | Yes      | Stack for `start()`                                |
| `program.update`      | Yes      | Stack for `update()`                               |
| `program.update_slow` | No       | Stack for `update_slow()`                          |
| `program.functions`   | Yes      | Named stacks, in the order they are written        |
| `layout`              | No       | Stack positions in the editor; no effect on Python |

Unknown fields are refused.

`layout` keys are `start`, `update`, `update_slow`, `functions.<name>`, and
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

Three blocks hold what other blocks cannot express:

| Block               | Content                                  |
| ------------------- | ---------------------------------------- |
| `python.code`       | One or more lines of Python              |
| `python.expression` | One line of Python that gives a value    |
| `python.comment`    | Comment text                             |

The generator copies this code without checking it. A line inside a
triple-quoted string is indented with the rest of the block.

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
- A helper name such as `queue` is reserved only in a program with a block that uses
  that helper.
- A variable belongs to its stack unless `variables` lists it.
- A function cannot run itself, directly or through other functions.

## Problems

A refused program gives a list of problems. Each has a location, a message, and a
code:

```
program.update[0].inputs.speed: Enter a number from -1 to 1. [out_of_range]
```

Codes: `bad_choice`, `bad_connection`, `bad_format`, `bad_library`, `bad_name`,
`bad_type`, `bad_value`, `bad_version`, `duplicate_name`, `empty_slot`,
`function_loop`, `missing_body`, `missing_input`, `out_of_range`, `reserved_name`,
`unknown_block`, `unknown_field`, `unknown_function`, `unknown_variable`.

Limits apply to literal numbers only. A variable's value is not known until the
program runs.

## Shared Test Cases

`tests/cases/` pairs saved programs with their exact Python. Any other
implementation of the generator must give the same bytes.

| Folder         | Conversion                       |
| -------------- | -------------------------------- |
| `valid/`       | Default                          |
| `empty_slots/` | Refused, or with `--allow-empty` |
