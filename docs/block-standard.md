# Block Standard

Target library: racecar-neo-library `v0.9.4-bot`.

## Table of Contents

- [Block Model](#block-model)
- [Program Structure](#program-structure)
- [Block Definition Format](#block-definition-format)
- [Block Colors](#block-colors)
- [Lab D Block Set](#lab-d-block-set)
- [Gamepad and Sensor Blocks](#gamepad-and-sensor-blocks)
- [Operation Blocks](#operation-blocks)
- [Data Processing Blocks](#data-processing-blocks)
- [Display Blocks](#display-blocks)
- [Control Blocks](#control-blocks)
- [Modules Blocks](#modules-blocks)
- [Generated Program](#generated-program)
- [Simulator and Car Support](#simulator-and-car-support)

## Block Model

A block is a visual element and a piece of Python at the same time. Blocks that use the
car or its data call racecar-neo-library; the others are plain Python, such as `a + b`. One
definition describes both sides. The editor, the generator, and the tests read
that definition.

| Kind        | Shape and connection            | Python                     |
| ----------- | ------------------------------- | -------------------------- |
| `event`     | Top of a stack                  | Function definition        |
| `statement` | Stacks above and below          | One statement              |
| `container` | Statement that holds a stack    | `if`, `for`                |
| `value`     | Plugs into an input             | Expression                 |

Value types are `number`, `boolean`, `text`, `color`, `list`, `image`,
`contour`, `range` (a color range), `named_range` (a color range with a name), `marker`,
`object`, `matrix` (a dot matrix pattern), `point` (a waypoint), and `any`. A value block connects only to an input of its own type;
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
| `also`     | Other Python with the same meaning, accepted when Python becomes blocks. An entry can give `inputs` that its Python leaves out |
| `bodies`   | Stacks inside a container, each with its own code template       |
| `returns`  | Value type of a value block                                      |
| `order`    | How tightly the code of a value block holds together             |
| `whole`    | `true` when a number has no fraction, `"inputs"` when that depends on the inputs |
| `api`      | Library methods the block uses; tests check that they exist      |
| `helpers`  | Support code the generator adds to the program once              |
| `needs`    | Block that must run before this one in `on update`               |
| `support`  | Where the block has an effect: `sim`, `car`, or both             |

A `choice` input lists its `options`. Its `python` map gives the code for each
option when that is not the option itself, such as `forward` for `0`.

A `list` input with `spread` gives each item to the function as its own argument.

A `list` input with `format` makes one text from its items, as an f-string. An input
with `pair` holds two parts, and gives each to the function as its own argument:
`BLUE[0], BLUE[1]`.

A `variable` input can have an `access`: `set` when the block creates the variable,
`change` when the variable must exist already. Without it, the block only reads.

An input with `keyword` is an optional argument of the library function. The generator
writes it as `keyword=value`, in the order of the template, and leaves it out when the
value is its `default`. With `always`, it is written every time. A call with any of these
arguments, in any order, becomes the block, and the missing ones get their defaults. The
defaults must be the library's; tests compare them. This input writes `max_range=500`, and
nothing for 1000:

```json
"range": {"type": "number", "default": 1000, "keyword": "max_range"}
```

With `positional`, the argument is written without its name, before those with names. All of these
except the last one need `always`. A call that gives them by name also becomes the block.

A `trailing` input is a last item of a list in Python. It is left out when it and every later item
have their default. In front of another item, an empty one is `None`.

A `list` input with `items` takes only values of that type, such as `point`.

A `text` input with `hex` takes a color such as `#00a0ff`.

An input with `keyword` or `trailing` may stay empty when its default is `null`. The argument is then
left out.

An input with `more` is not in the block's label. It has a `label` of its own, and the editor
shows it after **+** is pressed. **-** gives these inputs their defaults and hides them.

A stack in `bodies` can have a `joined` template and label. They are used when the stack
holds only one block, with the same `id` as the block around it. This is how `else` with
only an `if` becomes `elif`.

An `order` on an input is the lowest that fits there without parentheses. The
generator adds parentheses around a value with a lower order, so the Python always
runs in the order the blocks are nested.

| Order | Code                                    |
| ----- | --------------------------------------- |
| 1     | `code` block                            |
| 2     | `or`                                    |
| 3     | `and`                                   |
| 4     | `not`                                   |
| 5     | `<`, `<=`, `==`, `!=`, `>`, `>=`, `in`  |
| 6     | `+`, `-`                                |
| 7     | `*`, `/`, `%`                           |
| 8     | Negative number, `**`                   |
| 9     | Everything else; the default for a block |

A released `id` is never renamed or reused.

## Block Colors

| Category         | `category` | Fill      | Text      | Contrast |
| ---------------- | ---------- | --------- | --------- | -------- |
| Events           | `event`    | `#505166` | `#FFFFFF` | 7.75:1 |
| Driving          | `drive`    | `#A01936` | `#FFFFFF` | 7.82:1 |
| Gamepad          | `gamepad`  | `#F49A4B` | `#231F20` | 7.43:1 |
| Sensors          | `sensor`   | `#19686C` | `#FFFFFF` | 6.49:1 |
| Images           | `image`    | `#19686C` | `#FFFFFF` | 6.49:1 |
| Display          | `display`  | `#505166` | `#FFFFFF` | 7.75:1 |
| Modules          | `modules`  | `#2F4B8F` | `#FFFFFF` | 8.32:1 |
| Logic            | `logic`    | `#E3E3EB` | `#231F20` | 12.77:1 |
| Math             | `math`     | `#E3E3EB` | `#231F20` | 12.77:1 |
| Variables        | `variable` | `#E3E3EB` | `#231F20` | 12.77:1 |
| Lists            | `list`     | `#E3E3EB` | `#231F20` | 12.77:1 |
| Text and code    | `text`     | `#E3E3EB` | `#231F20` | 12.77:1 |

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
| button (button) pressed        | `value`     | `rc.controller.was_pressed(rc.controller.Button.A)`  |
| clear drive steps              | `statement` | `queue.clear()`                                      |
| add drive step                 | `statement` | `add_step(<time>, <speed>, <angle>)`                 |
| follow drive steps             | `statement` | `follow_steps()`                                     |
| stop                           | `statement` | `rc.drive.stop()`                                    |
| drive: speed, angle            | `statement` | `rc.drive.set_speed_angle(<speed>, <angle>)`         |
| set (name) to (value)          | `statement` | `<name> = <value>`                                   |
| (name)                         | `value`     | `<name>`                                             |
| print (text)                   | `statement` | `print(<text>)`                                      |

Library functions of this set: `Controller.was_pressed`, `Drive.stop`,
`Drive.set_speed_angle`, and `Racecar.get_delta_time`. `follow drive steps` calls the last
two from its support code.

The set also has `on slow update`, `code`, and `comment` blocks. `if` has an
optional `else` stack. Between them it can have any number of `else if` branches, which
become `elif`.

`set` and its value block name a tuned number, such as `STRAIGHT_TIME`. The name
is local to its stack unless the program lists it as shared.

## Gamepad and Sensor Blocks

All of these are `value` blocks except `save map` and the block that sets two variables. "Car" means that the simulator gives an empty or
fixed value.

| Block                         | Returns | Works On | Library Function                        |
| ----------------------------- | ------- | -------- | --------------------------------------- |
| button (button) held          | boolean | Both     | `Controller.is_down`                    |
| button (button) released      | boolean | Both     | `Controller.was_released`               |
| (trigger) trigger             | number  | Both     | `Controller.get_trigger`                |
| (joystick) joystick (axis)    | number  | Both     | `Controller.get_joystick`               |
| set (x) and (y) to x and y of (joystick) joystick |  | Both | `Controller.get_joystick`         |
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
| save map                      |         | Car      | `Slam.save_map`                         |
| map save status               | text    | Car      | `Slam.get_save_status`                  |

- Vector readings pick one direction: `forward`, `left`, or `up`, and `yaw`,
  `pitch`, or `roll`. Yaw is positive in a left turn.
- `map position` gives `x` and `y` in meters and `heading` in degrees. It gives 0
  when the car has no position, so check `map position is known` first.
- `map at` is true for `unknown` when there is no map.
- In the first frame of a simulator scene, the acceleration and the magnetic
  field are not settled yet.

`src/definitions/no_blocks.json` lists each library function or module without a block,
and the reason:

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
| `ARMarker.get_corners_aruco_format` | Format of the ArUco library; the corner block gives rows and columns |
| `get_data_dir`                   | Folder for saved files; no block saves a file                          |
| `Display.create_window`          | The show blocks open the window themselves                             |
| `Display.set_matrix_intensity`   | No effect on the car or in the simulator                               |
| `Nav.wait`                       | Stops update until the goal ends; for Jupyter Notebook only            |
| `create_racecar`                 | Every generated program calls it                                       |
| `Racecar.set_start_update`       | Every generated program calls it                                       |
| `Racecar.go`                     | Every generated program calls it                                       |
| `Drive.get_max_speed`            | No block yet; a program can keep the value in a variable               |
| `racecar_behaviors`              | Calculations for racecar_modules                                       |

## Operation Blocks

These work in the simulator and on the car.

| Block                                    | Kind        | Python                            |
| ---------------------------------------- | ----------- | --------------------------------- |
| (a) < (b), also <=, ==, !=, >, >=        | `value`     | `<a> < <b>`                       |
| (a) and (b), (a) or (b), not (a)         | `value`     | `<a> and <b>`                     |
| text (a) is (b), also is not             | `value`     | `<a> == <b>`                      |
| text with values (parts)                 | `value`     | `f"Speed: {<speed>}"`             |
| text (a) followed by (b)                 | `value`     | `<a> + <b>`                       |
| text (text) (count) times                | `value`     | `<text> * <count>`                |
| (value) as text                          | `value`     | `str(<value>)`                    |
| text items of (list) in one text         | `value`     | `"".join(<list>)`                 |
| print values (values)                    | `statement` | `print(<value>, <value>)`         |
| (a) + (b), also -, *, /                  | `value`     | `<a> + <b>`                       |
| nothing                                  | `value`     | `None`                            |
| remainder of (a) / (b)                   | `value`     | `<a> % <b>`                       |
| (a) to the power of (b)                  | `value`     | `<a> ** <b>`                      |
| negative of (a)                          | `value`     | `-<a>`                            |
| (a) without decimals                     | `value`     | `int(<a>)`                        |
| round (a)                                | `value`     | `round(<a>)`                      |
| round (a) to (digits) decimals           | `value`     | `round(<a>, <digits>)`            |
| absolute value of (a)                    | `value`     | `abs(<a>)`                        |
| smaller of (a) and (b)                   | `value`     | `min(<a>, <b>)`                   |
| larger of (a) and (b)                    | `value`     | `max(<a>, <b>)`                   |
| increase (name) by (amount), also decrease | `statement` | `<name> += <amount>`            |
| list with (count) items                  | `value`     | `[<item>, <item>]`                |
| add (item) to end of (list)              | `statement` | `<list>.append(<item>)`           |
| insert (item) at (index) in (list)       | `statement` | `<list>.insert(<index>, <item>)`  |
| set item (index) of (list) to (value)    | `statement` | `<list>[<index>] = <value>`       |
| increase item (index) of (list) by (amount), also decrease | `statement` | `<list>[<index>] += <amount>` |
| remove item (index) from (list)          | `statement` | `<list>.pop(<index>)`             |
| take item (index) from (list)            | `value`     | `<list>.pop(<index>)`             |
| clear (list)                             | `statement` | `<list>.clear()`                  |
| item (index) of (list)                   | `value`     | `<list>[<index>]`                 |
| length of (list)                         | `value`     | `len(<list>)`                     |
| list with (item) (count) times           | `value`     | `[<item>] * <count>`              |
| (list) contains (item)                   | `value`     | `<item> in <list>`                |
| for each (name) in (list)                | `container` | `for <name> in list(<list>):`     |

- `for each` goes through a copy of the list, so a stack that adds items to the list
  still ends.
- Items are counted from 0, and -1 is the last item. A list can hold lists, such as
  drive steps in a queue.
- An item position and a repeat count need a whole number. A division or a sensor
  reading that can have a fraction is refused there until it goes through `round`.
- `text with values` holds a list of texts and values. A value that has both kinds of
  quotes, a backslash, or a `#` in its code gives `"...".format(<value>)`, because an
  f-string cannot hold it before Python 3.12.
- `without decimals` cuts the decimals off: 1.9 gives 1, and -1.9 gives -1.
- Lidar scans have a fixed size: read their items, but do not add or remove any.
- Dividing by 0, or using an item that is not in the list, stops the program with
  an error. Check the number or the length first.

`tests/cases/valid/lab_d_queue.blocks.json` builds the Lab D queue from these
blocks. Without the drive step blocks in the program, the name `queue` is free to use.

## Data Processing Blocks

These use `racecar_utils`. The generator adds `import racecar_utils as rc_utils`, and
`import cv2 as cv` for AR markers, to a program that needs them. Detected objects
exist only on the car; the other blocks work in both places.

| Block                                              | Returns | Library Function                  |
| -------------------------------------------------- | ------- | --------------------------------- |
| (value) limited from (low) to (high) | number | `clamp` |
| rescale (value) from (range) into (range) | number | `remap_range` |
| print (text) in (color) |  | `print_colored` |
| print warning (text) |  | `print_warning` |
| print error (text) |  | `print_error` |
| (text) in (color) | text | `format_colored` |
| distance at (angle) degrees in (scan) (cm) | number | `get_lidar_average_distance` |
| average distance over (window) degrees around (angle) degrees in (scan) (cm) | number | `get_lidar_average_distance` |
| (part) of closest point from (angle) to (angle) | number | `get_lidar_closest_point` |
| angle and distance of closest point from (angle) to (angle) | list | `get_lidar_closest_point` |
| (thing) is found | boolean | `is not None` |
| (thing) is not found | boolean | `is None` |
| (image) cropped to rows and columns | image | `crop` |
| (image) cropped to (area) | image | `crop` |
| image area: rows, columns | area | `((row, column), (row, column))` |
| image (image) beside (image) | image | `stack_images_horizontal` |
| image (image) above (image) | image | `stack_images_vertical` |
| draw dot on (image) at row and column |  | `draw_circle` |
| draw dot on (image) at point (point) |  | `draw_circle` |
| color range: hue, saturation, value | range | `((h, s, v), (h, s, v))` |
| contours of (color) in (image) | list | `find_contours` |
| largest contour in (contours) | contour | `get_largest_contour` |
| center (part) of contour (contour) | number | `get_contour_center` |
| row and column of center of contour (contour) | list | `get_contour_center` |
| area of contour (contour) (pixels) | number | `get_contour_area` |
| draw contour (contour) on (image) |  | `draw_contour` |
| distance at center of (depth) (cm) | number | `get_depth_image_center_distance` |
| distance at row and column of (depth) (cm) | number | `get_pixel_average_distance` |
| (part) of closest pixel in (depth) | number | `get_closest_pixel` |
| (depth) as colors | image | `colormap_depth_image` |
| (size) AR markers in (image) | list | `get_ar_markers` |
| ID of marker (marker) | number | `ARMarker.get_id` |
| orientation of marker (marker) | text | `ARMarker.get_orientation` |
| (part) of (corner) corner of marker (marker) | number | `ARMarker.get_corners` |
| look for (color) named (name) around marker (marker) |  | `ARMarker.detect_colors` |
| color range named (name): hue, saturation, value | named_range | `((h, s, v), (h, s, v), name)` |
| 6x6 AR markers in (image) with colors (colors) | list | `detect_colors` |
| (markers) with colors (colors) in (image) | list | `detect_colors` |
| color of marker (marker) | text | `ARMarker.get_color` |
| draw markers (markers) on (image) |  | `draw_ar_markers` |
| name of object (object) | text | `Detection.class_id` |
| (part) of object (object) | number | `Detection.score`, `Detection.bbox` |

- A camera image or a contour can be missing. Using a missing one stops the program
  with an error, so check it with `is found` first. An empty lidar scan does the same;
  check its length.
- A color range has the same form as in the labs. For a red range, the hue can start
  high and end low, such as 170 to 10.
- The blocks that give a row and a column, or an angle and a distance, hold two items.
  `item 0 of` gives the first.
- Draw on an image in a variable. The `color image` block gives a new copy each time.
- `as colors` lowers the depths in its input to its limit. Measure distances first.
- AR markers are 6x6 in the simulator and 5x5 on printed courses. For the colors of 5x5
  markers, plug `5x5 AR markers in` into `(markers) with colors`.
- `with colors` takes a list of named color ranges. `color of marker` then gives the name of
  the color with the largest area around the marker, or `not detected`.
- Lidar angles start at 0 in front of the car and increase clockwise.

`tests/cases/valid/line_follow.blocks.json` steers toward a blue line.

## Display Blocks

These work in the simulator and on the car.

| Block                                            | Kind        | Library Function               |
| ------------------------------------------------ | ----------- | ------------------------------ |
| show image (image)                               | `statement` | `Display.show_color_image`     |
| show depth image (depth) up to (range) (cm)      | `statement` | `Display.show_depth_image`     |
| show lidar scan (scan) up to (range) (cm)        | `statement` | `Display.show_lidar`           |
| show text (text) on dot matrix                   | `statement` | `Display.show_text`            |
| show pattern (pattern) on dot matrix             | `statement` | `Display.set_matrix`           |
| empty pattern                                    | `value`     | `Display.new_matrix`           |
| pattern on dot matrix                            | `value`     | `Display.get_matrix`           |
| turn on dot at row and column, also off          | `statement` | `<pattern>[<row>, <column>] = 1` |
| pattern of (image) where brighter than (level)   | `value`     | `pixelate_image`               |
| set all LEDs to (color)                          | `statement` | `Led.set_color`                |
| set LED (number) to (color)                      | `statement` | `Led.set_pixel`                |
| set LEDs to colors (list)                        | `statement` | `Led.set_pixels`               |
| turn off all LEDs                                | `statement` | `Led.clear`                    |
| (color name)                                     | `value`     | `(<red>, <green>, <blue>)`     |
| color: red, green, blue                          | `value`     | `(<red>, <green>, <blue>)`     |
| LED colors                                       | `value`     | `Led.get_pixels`               |
| number of LEDs                                   | `value`     | `Led.get_num_pixels`           |
| name telemetry values (names)                    | `statement` | `Telemetry.declare_variables`  |
| record telemetry values (values)                 | `statement` | `Telemetry.record`             |
| save telemetry graph                             | `statement` | `Telemetry.visualize`          |

- The dot matrix has 8 rows and 24 columns. Row 0 is the top and column 0 the left.
- Changing a dot changes the pattern in the variable. Show the pattern to see it.
- `show text` turns numbers into text, because the car accepts only text.
- LED 0 is at the front left of the car. The numbers run back along the left side,
  around the rear, and forward to LED 83 at the front right.
- Name the telemetry values once, in `on start`. Record the same number of values
  each time, in the same order. A different number stops the program with an error.
- The simulator saves the telemetry graph when the program ends. On the car, use
  `save telemetry graph`. Saving takes longer than a frame, so stop the car first.

## Control Blocks

"Car" means that the block does nothing in the simulator, which prints one warning.

| Block                                              | Kind        | Works On | Library Function               |
| -------------------------------------------------- | ----------- | -------- | ------------------------------ |
| set max speed to (speed)                           | `statement` | Both     | `Drive.set_max_speed`          |
| set time between slow updates to (time) (s)        | `statement` | Both     | `Racecar.set_update_slow_time` |
| navigate to x (x) y (y) (m)                        | `statement` | Car      | `Nav.go_to`                    |
| navigate to x (x) y (y) (m) facing (heading) (degrees) | `statement` | Car  | `Nav.go_to`                    |
| navigate forward (distance) (m)                    | `statement` | Car      | `Nav.move`                     |
| waypoint: x (x) y (y) (m), heading, radius         | `value`     | Both     |                                |
| navigate through waypoints (points) speed (speed) (m/s) | `statement` | Car      | `Nav.follow`                   |
| number of current waypoint                         | `value`     | Car      | `Nav.get_waypoint`             |
| run mission (name)                                 | `statement` | Car      | `Nav.run_mission`              |
| cancel navigation                                  | `statement` | Car      | `Nav.cancel`                   |
| navigation has a goal                              | `value`     | Car      | `Nav.is_active`                |
| navigation is (status)                             | `value`     | Car      | `Nav.get_status`               |
| navigation status                                  | `value`     | Car      | `Nav.get_status`               |
| distance left to waypoint (m)                      | `value`     | Car      | `Nav.get_distance_left`        |
| navigation path                                    | `value`     | Car      | `Nav.get_path`                 |
| mission names                                      | `value`     | Car      | `Nav.get_missions`             |

- Speed values are a share of the max speed, which starts at 0.25.
- The first slow update runs in the first frame. A new time counts from the next one.
- Navigation needs a loaded map. Positions are map meters, and headings are degrees.
- A new goal starts only when no other goal is active. The car prints why it refused one.
- While a goal is active, the program keeps running and the car ignores drive blocks.
- A waypoint writes `[x, y]`, `[x, y, heading]`, or `[x, y, heading, radius]`. An empty heading
  is any, and the radius is the distance in meters that counts as reached.
- `number of current waypoint` starts at 0.
- A negative distance in `navigate forward` backs the car up.
- `distance left to waypoint` gives 0 without a goal, so check `navigation has a goal`
  first.
- `navigation path` is a list of points, each with x and y.

## Modules Blocks

These call `racecar_modules`, the behaviors of the RACECAR Neo Modules app. The generator adds
`import racecar_modules as modules` to a program that needs it.

| Block                                              | Kind        | Library Function  |
| -------------------------------------------------- | ----------- | ----------------- |
| begin Modules: state (name)                        | `statement` | `begin`           |
| restart state                                      | `statement` | `restart`         |
| set safety stop to (distance) (m)                  | `statement` | `set_safety_stop` |
| waypoints are on map (name)                        | `statement` | `set_map`         |
| Line Follow: speed, hue, and more settings         | `statement` | `line_follow`     |
| Wall Follow: speed, mode, and more settings        | `statement` | `wall_follow`     |
| Marker Follow: speed, type, ID, and more settings  | `statement` | `marker_follow`   |
| Car Follow: speed, class, and more settings        | `statement` | `car_follow`      |
| Waypoint Follow: waypoints (list), speed           | `statement` | `waypoint_follow` |
| Instructions: steps (list), speed                  | `statement` | `instruction_follow` |
| Manual Drive: speed, and the control of each direction | `statement` | `manual_drive` |
| Stop                                               | `statement` | `stop`            |
| On AR Marker Detect: type, ID, size (pixels) | `value` | `marker_seen` |
| On Object Detect: class, size (pixels), and more settings | `value` | `object_seen` |
| On Line Detect: hue, and more settings | `value` | `line_seen` |
| On Line Loss: time (s), and more settings | `value` | `line_lost` |
| On AR Marker Loss: time (s), and more settings | `value` | `marker_lost` |
| On Object Loss: time (s), and more settings | `value` | `object_lost` |
| On Obstacle Detect: distance (m) | `value` | `safety_stopped` |
| On Path Clear: distance (m), time (s) | `value` | `path_clear` |
| On Time Elapsed: time (s) | `value` | `time_passed` |
| On Distance Driven: distance (m) | `value` | `distance_driven` |
| On Turn Angle: angle (degrees), direction | `value` | `turned` |
| On Button Press: button | `value` | `button_pressed` |
| On Car Stuck: time (s) | `value` | `car_stuck` |
| On Finish of Instructions | `value` | `steps_finished` |
| On Finish of Waypoint Follow | `value` | `waypoints_finished` |
| On Waypoint Unreachable | `value` | `waypoint_unreachable` |
| On Waypoint Reached: x, y (m), and more settings | `value` | `at_waypoint` |
| On Localization Loss: time (s) | `value` | `localization_lost` |
| On Localization Found | `value` | `localization_found` |
| Dot Matrix: text | `statement` | `show_text` |
| LED Strip: pattern, color, and speed | `statement` | `led_pattern` |
| Capture Image: image, at state enter or exit, and dataset | `statement` | `capture_image` |
| Record Data: preset | `statement` | `record` |
| Stop Recording | `statement` | `stop_recording` |

- A program keeps the name of its state in a shared variable, and picks the behavior with
  `if` and `else if`. `begin Modules` comes first in `on update`, and a behavior without it is
  a problem.
- The checks return true or false, for an `if`. The loss checks watch the target of the running
  behavior until a setting behind **+** is filled.
- `Car Follow`, `Waypoint Follow`, and the blocks for objects, waypoints, localization, images, and recordings work on
  the car only.
- With an empty class, `Car Follow` follows an object of any class. With an empty ID,
  `Marker Follow` follows the largest marker.
- Set the marker type to 6x6 in the simulator. Printed courses use 5x5.
- Put `Record Data` in `on start`.
- A safety stop of 0 (m) is off.
- Each step of `Instructions` is a list with a time in seconds, a speed, and an angle.
- Times and distances of a state start from 0 when the variable changes. `restart state` starts
  them again when a state goes back to itself.
- `modules` cannot be the name of a variable in a program with these blocks.

`tests/cases/valid/modules.blocks.json` switches between two lines with button A, and
`tests/cases/valid/modules_behaviors.blocks.json` goes through the other behaviors.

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
`python3 <file>.py` on the car. [integration.md](integration.md) describes the launch, the
library calls, and the differences between the two.

Blocks for `rc.nav`, `rc.slam`, `rc.vision`, and
`rc.physics.get_rc_channels()` list only `car` in `support`. The simulator
versions of those calls return empty or fixed values.
