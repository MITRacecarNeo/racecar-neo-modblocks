# Architecture

## Overview

modblocks is a block-programming abstraction layer above racecar-neo-library.

```
block program -> modblocks -> racecar-neo-library -> RACECAR Neo (car or simulator)
```

## Components

None implemented.

## Interfaces

| Interface           | Direction | Definition                                        |
| ------------------- | --------- | ------------------------------------------------- |
| racecar-neo-library | Consumed  | `library/racecar_core.py` in racecar-neo-library  |
