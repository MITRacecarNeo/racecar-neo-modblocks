# Block Standard

Status: draft. Target library: racecar-neo-library `v0.9.3-bot`.

## Table of Contents

- [Block Model](#block-model)
- [Program Structure](#program-structure)
- [Block Definition Format](#block-definition-format)
- [Block Colors](#block-colors)
- [Lab D Block Set](#lab-d-block-set)
- [Gamepad and Sensor Blocks](#gamepad-and-sensor-blocks)
- [Generated Program](#generated-program)
- [Simulator and Car Support](#simulator-and-car-support)

## Block Model

A block is a visual element and a Python function call at the same time. One
definition describes both sides. The editor, the generator, and the tests read
that definition.

| Kind        | Shape and connection            | Python                     |
| ----------- | ------------------------------- | -------------------------- |
| `event`     | Top of a stack                  | Function definition        |
| `statement` | Stacks above and below          | One statement              |
| `container` | Statement that holds a stack    | `if`, `for`                |
| `value`     | Plugs into an input             | Expression                 |

Value types are `number`, `boolean`, `text`, `color`, `list`, `image`,
`contour`, and `any`. A value block connects only to an input of its own type;
`any` connects to every type. Other inputs are typed or picked in the block:
`choice`, `variable`, `function`, `code`, and `comment`.

## Program Structure

Every program follows the library's start/update model:

- One `on start` stack becomes `start()`. It runs once when the program starts.
- One `on update` stack becomes `update()`. It runs every frame, about 60 times
  per second.
- An optional `on slow update` stack becomes `update_slow()`. It runs once per
  second by default.
- `define` stacks become named functions, called from either stack.

Apart from `code` blocks, which are not checked, no block waits or loops forever: `update()` must return before the next frame.
Timed driving uses a queue of steps. `add drive step` appends
`[time, speed, angle]`, and `follow drive steps` in `on update` runs the first
step until its time is used up, then moves to the next. An empty queue stops the
car. Students place `follow drive steps` themselves; the generator never adds it.

## Block Definition Format

One JSON object per block, in `src/definitions/`:

```json
{
  "id": "steps.add",
  "kind": "statement",
  "category": "drive",
  "label": "add drive step: time {time} speed {speed} angle {angle}",
  "inputs": {
    "time":  {"type": "number", "min": 0, "default": 1, "unit": "s"},
    "speed": {"type": "number", "min": -1, "max": 1, "default": 0.5},
    "angle": {"type": "number", "min": -1, "max": 1, "default": 0}
  },
  "python": "add_step({time}, {speed}, {angle})",
  "helpers": ["add_step"],
  "support": ["sim", "car"]
}
```

| Field      | Meaning                                                          |
| ---------- | ---------------------------------------------------------------- |
| `id`       | Permanent name, `group.action`; saved programs refer to it       |
| `kind`     | Row of the Block Model table                                     |
| `label`    | Text on the block; `{name}` marks an input                       |
| `group`    | Heading above the block in the toolbox                           |
| `inputs`   | Type, limits, default, and unit of each input                    |
| `python`   | Code template                                                    |
| `bodies`   | Stacks inside a container, each with its own code template       |
| `returns`  | Value type of a value block                                      |
| `api`      | Library methods the block uses; tests check that they exist      |
| `helpers`  | Support code the generator adds to the program once              |
| `support`  | Where the block has an effect: `sim`, `car`, or both             |

A `choice` input lists its `options`. Its `python` map gives the code for each
option when that is not the option itself, such as `forward` for `0`.

A released `id` is never renamed or reused.

## Block Colors

| Category         | `category` | Fill      | Text      | Contrast |
| ---------------- | ---------- | --------- | --------- | -------- |
| Events           | `event`    | `#505166` | `#FFFFFF` | 7.75:1 |
| Driving          | `drive`    | `#A01936` | `#FFFFFF` | 7.82:1 |
| Gamepad          | `gamepad`  | `#F49A4B` | `#231F20` | 7.43:1 |
| Sensors          | `sensor`   | `#19686C` | `#FFFFFF` | 6.49:1 |
| Logic and values | `logic`    | `#E3E3EB` | `#231F20` | 12.77:1 |

`src/definitions/categories.json` holds these values and the icons. Text contrast
is at least 4.5:1 (WCAG 2.2 AA). Each category also has an icon, so
color is never the only cue. Every block has a 1 px outline that separates it
from the workspace in light and dark themes.

## Lab D Block Set

| Block                          | Kind        | Python                                               |
| ------------------------------ | ----------- | ---------------------------------------------------- |
| on start                       | `event`     | `def start():`                                       |
| on update                      | `event`     | `def update():`                                      |
| define (name)                  | `event`     | `def <name>():`                                      |
| run (name)                     | `statement` | `<name>()`                                           |
| if (condition)                 | `container` | `if <condition>:`                                    |
| repeat (count)                 | `container` | `for _ in range(<count>):`                           |
| button (A, B, X, Y) pressed    | `value`     | `rc.controller.was_pressed(rc.controller.Button.A)`  |
| clear drive steps              | `statement` | `queue.clear()`                                      |
| add drive step                 | `statement` | `add_step(<time>, <speed>, <angle>)`                 |
| follow drive steps             | `statement` | `follow_steps()`                                     |
| stop                           | `statement` | `rc.drive.stop()`                                    |
| set (name) to (value)          | `statement` | `<name> = <value>`                                   |
| (name)                         | `value`     | `<name>`                                             |
| print (text)                   | `statement` | `print(<text>)`                                      |

The set also has `on slow update`, `code`, and `comment` blocks. `if` has an
optional `else` stack.

`set` and its value block name a tuned number, such as `STRAIGHT_TIME`. The name
is local to its stack unless the program lists it as shared.

## Gamepad and Sensor Blocks

All of these are `value` blocks. "Car" means that the simulator gives an empty or
fixed value.

| Block                         | Returns | Works On | Library Function                        |
| ----------------------------- | ------- | -------- | --------------------------------------- |
| button (button) held          | boolean | Both     | `Controller.is_down`                    |
| button (button) released      | boolean | Both     | `Controller.was_released`               |
| (trigger) trigger             | number  | Both     | `Controller.get_trigger`                |
| (joystick) joystick (axis)    | number  | Both     | `Controller.get_joystick`               |
| color image                   | image   | Both     | `Camera.get_color_image`                |
| depth image (cm)              | image   | Both     | `Camera.get_depth_image`                |
| image width (pixels)          | number  | Both     | `Camera.get_width`                      |
| image height (pixels)         | number  | Both     | `Camera.get_height`                     |
| depth camera range (cm)       | number  | Both     | `Camera.get_max_range`                  |
| detected objects              | list    | Car      | `Vision.get_detections`                 |
| lidar scan (cm)               | list    | Both     | `Lidar.get_samples`                     |
| lidar scan size               | number  | Both     | `Lidar.get_num_samples`                 |
| measured speed (m/s)          | number  | Both     | `Physics.get_encoder_speed`             |
| acceleration (axis) (m/s^2)   | number  | Both     | `Physics.get_linear_acceleration`       |
| turn rate (axis) (rad/s)      | number  | Both     | `Physics.get_angular_velocity`          |
| magnetic field (axis) (T)     | number  | Both     | `Physics.get_magnetic_field`            |
| battery voltage (V)           | number  | Both     | `Physics.get_battery_voltage`           |
| battery current (A)           | number  | Both     | `Physics.get_battery_current`           |
| RC transmitter (channel)      | number  | Car      | `Physics.get_rc_channels`               |
| frame time (s)                | number  | Both     | `Racecar.get_delta_time`                |
| map mode                      | text    | Car      | `Slam.get_mode`                         |
| map name                      | text    | Car      | `Slam.get_map_name`                     |
| map position is known         | boolean | Car      | `Slam.is_localized`                     |
| map position (part)           | number  | Car      | `Slam.get_pose`                         |
| map at x (x) y (y) is (state) | boolean | Car      | `Slam.get_map`, `OccupancyMap.value_at` |
| map save status               | text    | Car      | `Slam.get_save_status`                  |

- Vector readings pick one direction: `forward`, `left`, or `up`, and `yaw`,
  `pitch`, or `roll`. Yaw is positive in a left turn.
- `map position` gives `x` and `y` in meters and `heading` in degrees. It gives 0
  when the car has no position, so check `map position is known` first.
- `map at` is true for `unknown` when there is no map.
- In the first frame of a simulator scene, the acceleration and the magnetic
  field are not settled yet.

`src/definitions/no_blocks.json` lists each library function without a block, and
the reason:

| Library Function                 | Reason                                                                 |
| -------------------------------- | ---------------------------------------------------------------------- |
| `Camera.get_color_image_async`   | Reads outside start and update; for Jupyter Notebook only              |
| `Camera.get_depth_image_async`   | Reads outside start and update; for Jupyter Notebook only              |
| `Lidar.get_samples_async`        | Reads outside start and update; for Jupyter Notebook only              |
| `Vision.get_detections_async`    | Reads outside start and update; for Jupyter Notebook only              |
| `Slam.get_pose_async`            | Reads outside start and update; for Jupyter Notebook only              |
| `Camera.get_color_image_no_copy` | Same picture as get_color_image, but drawing on it changes later reads |
| `OccupancyMap.to_cell`           | Row and column of the map array; map blocks use meters                 |
| `OccupancyMap.to_point`          | Row and column of the map array; map blocks use meters                 |
| `heading_degrees`                | Conversion inside the library; get_pose already gives degrees          |

## Generated Program

Blocks for one Lab D obstacle, with placeholder numbers that need tuning on the
course:

```
on start                          define drive_zigzag
  stop                              clear drive steps
  clear drive steps                 set STRAIGHT_TIME to 1.5
                                    add drive step: STRAIGHT_TIME, 0.5, 0
on update                           add drive step: 1, 0.5, 1
  if button A pressed               add drive step: 1, 0.5, -1
    run drive_zigzag
  follow drive steps
```

Output, a standalone file that needs only the library:

```python
import racecar_core

rc = racecar_core.create_racecar()

# Drive steps to run, each [time remaining, speed, angle]
queue = []


def add_step(time, speed, angle):
    queue.append([time, speed, angle])


def follow_steps():
    speed = 0
    angle = 0
    if len(queue) > 0:
        speed = queue[0][1]
        angle = queue[0][2]
        queue[0][0] -= rc.get_delta_time()
        if queue[0][0] <= 0:
            queue.pop(0)
    rc.drive.set_speed_angle(speed, angle)


def drive_zigzag():
    queue.clear()
    STRAIGHT_TIME = 1.5
    add_step(STRAIGHT_TIME, 0.5, 0)
    add_step(1, 0.5, 1)
    add_step(1, 0.5, -1)


def start():
    rc.drive.stop()
    queue.clear()


def update():
    if rc.controller.was_pressed(rc.controller.Button.A):
        drive_zigzag()
    follow_steps()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
```

The queue code matches Lab D in racecar-neo-outreach-labs, with `speed` and
`angle` set to 0 before the queue check.

## Simulator and Car Support

The same file runs in both places: `racecar sim <file>.py` for the simulator,
`python3 <file>.py` on the car.

Blocks for `rc.nav`, `rc.slam`, `rc.vision`, and
`rc.physics.get_rc_channels()` list only `car` in `support`. The simulator
versions of those calls return empty or fixed values.
