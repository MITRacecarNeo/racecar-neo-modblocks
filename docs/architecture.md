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
[block-standard.md](block-standard.md).

## Toolchain

| Part                       | Tool                |
| -------------------------- | ------------------- |
| Test editor and generator  | TypeScript, Blockly |
| Generated Python checks    | pytest              |

## Components

None implemented.

## Interfaces

| Interface           | Direction | Definition                                        |
| ------------------- | --------- | ------------------------------------------------- |
| racecar-neo-library | Consumed  | `library/racecar_core.py` in racecar-neo-library  |
