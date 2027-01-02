# Test Log

One entry per run. Record numbers, not adjectives.

---

## Block Core - 2026-12-27

### Setup

Windows 11, Node.js 14.18.1, TypeScript 5.9.3, Python 3.9,
racecar-neo-library `v0.9.3-bot` (29770be). No simulator or car.

### Method

`python scripts/check.py`: build, ruff, black, mypy, pytest. The four Lab D
obstacles run on the fake car at 60 frames per second.

### Observations

- pytest: 82 passed, 0 failed, 0 skipped.
- Each drive step held within 1.5 frames (25 ms) of its set time.

### Conclusion

The generated Lab D program matches its blocks on the fake car. Step times are
placeholders until a simulator run.

---

## Test Editor - 2026-12-27

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, Playwright 1.60.0 with
headless Chromium. No simulator or car.

### Method

`python scripts/check.py`. Browser tests open and save the shared cases, build a
Lab D zigzag program by mouse, add and edit blocks by keyboard only, and run
axe-core for WCAG 2.2 A and AA in light and dark themes.

### Observations

- pytest: 104 passed, 0 failed, 0 skipped.
- The four shared cases saved and reopened with no change to the program.
- axe-core: 0 violations on two programs in both themes.

### Conclusion

A Lab D program can be built, saved, reopened, and exported with blocks only. A
manual keyboard pass by a person is still needed.

---

## Simulator Run - 2026-12-27

### Setup

Windows 11, RacecarSim v2.9.6 with its autograder, Python 3.9,
racecar-neo-library `v0.9.3-bot` (29770be). No car.

### Method

`python scripts/run_simulator.py RacecarSim.exe tests/cases/valid/lab_d.blocks.json`,
four times in a row. Each run converts the saved blocks to Python and drives the
four scored Lab D scenes once.

### Observations

| Obstacle | Points, All Runs | Time | Limit |
| --- | --- | --- | --- |
| Zigzag | 5 of 5 | 13.62 to 13.64 s | 20 s |
| Spiral | 5 of 5 | 27.12 to 27.15 s | 30 s |
| Hallway | 5 of 5 | 19.12 to 19.15 s | 30 s |
| Maze | 5 of 5 | 54.49 s | 60 s |

- The program drives by time only and uses no sensors.
- A wall stands close behind the Spiral and Maze finishes. Steps that stopped at
  the center of the finish zone sometimes hit it, so the steps stop about 0.2 m
  short.
- On Windows the library exits with `ConnectionResetError` when the program
  starts before the simulator listens. `scripts/run_simulator.py` waits for the
  simulator first.

### Conclusion

The Lab D blocks complete all four obstacles in this simulator version. The step
times are tuned to the simulated car. A real car needs its own.

---

## Sensor Blocks - 2026-12-27

### Setup

Windows 11, RacecarSim v2.9.6, Python 3.9, racecar-neo-library `v0.9.3-bot`
(29770be). No car.

### Method

- `python scripts/check.py`. `tests/cases/valid/sensors.blocks.json` uses every new
  block. It runs on the fake car, and on the real library with a fake simulator.
- RacecarSim: the same program for one run of the four Lab D scenes. A second
  program read the motion and gamepad blocks once per second while the car stood,
  drove straight at speed 0.5, turned left, and stopped.

### Observations

- pytest: 186 passed, 0 failed, 0 skipped.
- The camera, depth, and lidar blocks gave full-size data in RacecarSim.

| Reading in RacecarSim | Standing | Driving at 0.5 |
| --- | --- | --- |
| Measured speed | 0 m/s | 0.51 to 0.53 m/s |
| Acceleration up | 9.79 to 9.86 m/s^2 | 9.80 to 9.91 m/s^2 |
| Magnetic field up | -47 uT | -47 uT |
| Battery current | 2.5 A | 5.5 to 5.7 A |

- Yaw rate in the left turn: 0.75 rad/s.
- The first frame of a scene read 2.5 m/s^2 up and a magnetic field of 0.
- The map and detection blocks gave their empty values, and the program kept
  running.

### Conclusion

The sensor blocks read the simulated car. The map, detection, and RC transmitter
blocks have run only against fake data and still need a car.

---

## Operation Blocks - 2026-12-27

### Setup

Windows 11, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be). No RacecarSim
run and no car.

### Method

- pytest, without `test_port_in_use_is_noticed`: another program was using the
  simulator ports.
- 300 random nested expressions, compared with the same expressions with
  parentheses around every part.
- `lab_d_queue` and the zigzag of `lab_d`, frame by frame on the fake car.
  `lab_d_queue` also on the real library with a fake simulator.

### Observations

- pytest: 239 passed, 0 failed, 1 left out.
- All 300 expressions kept the order of the blocks.
- Both zigzag programs sent the same speed and angle in all 900 frames.

### Conclusion

A queue built from list blocks drives like the drive step blocks on the fake car.
It has not run in RacecarSim.

---

## Data Processing Blocks - 2026-12-27

### Setup

Windows 11, Python 3.9, OpenCV 4.8.1, racecar-neo-library `v0.9.3-bot` (29770be).
RacecarSim v2.9.6. No car.

### Method

- `python scripts/check.py`.
- `images` uses every image, depth, marker, and lidar block. It runs on the fake car,
  and on the real library with a fake simulator. The picture holds a blue box and AR
  marker 7 with a red border; the depth image holds one near object.
- `line_follow` on the fake car, with the camera image and without it.
- RacecarSim: all four Lab D obstacles with every drive step block replaced by list
  blocks, one run. Then the blocks of `images` once per second for one minute, while
  driving at 0.4.

### Observations

- pytest: 315 passed, 0 failed, 0 skipped.
- Both fakes gave the same box center (230, 90), box area (3481 pixels), marker (7, UP,
  red), and lidar distances.
- `line_follow` steered to 0.031 for a line center at column 330 of 640. It kept that
  angle when the image was missing.
- RacecarSim, with the queue built from list blocks: 5 of 5 points on each obstacle, in
  13.6, 27.2, 19.1, and 54.5 s.
- RacecarSim, image blocks: contours, depth distances, and lidar distances changed as
  the car moved, and the program did not stop. The scene has no AR markers, and the
  simulator has no object detection.
- The library stops with an error for a missing image or contour, and for an empty
  lidar scan.

### Conclusion

A queue built from list blocks completes Lab D in RacecarSim. The contour, depth, and
lidar blocks work on simulator images. AR marker and detected object blocks have run
only on made-up data.

---

## Display Blocks - 2026-12-27

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be).
No simulator or car.

### Method

- ruff, black, mypy, and pytest, with the browser tests in one process.
- `show` uses the screen, dot matrix, LED, and telemetry blocks. It runs on the fake
  car, and on the real library with a fake simulator.
- The text contrast test opens every toolbox category, in light and dark.
- 24 blocks dropped in the editor, with the position read at the drop and 400 ms later.

### Observations

- pytest: 370 passed, 0 failed, 0 skipped (333 without a browser, 37 in the browser).
- The default color in the LED blocks was white on white (contrast 1.0). It now passes
  the 4.5 limit.
- 0 of 24 blocks moved after the drop helper returned.

### Conclusion

The display blocks generate the expected Python and run on both fakes. They have not
run in RacecarSim or on a car.

---

## AR Marker Run - 2026-12-28

### Setup

Windows 11, Python 3.9, OpenCV 4.8.1, racecar-neo-library `v0.9.3-bot` (29770be).
RacecarSim v2.9.6, Lab 5: AR Tag Decisions. No car.

### Method

One run of the seven autograder scenes, driving straight at 0.3. Once per second,
marker blocks print the ID, orientation, color, and two corners of each 6x6 marker, then
draw the markers on the image. The readings were compared with the saved images.

### Observations

| Scene                | ID  | Orientation | Color        | Readings |
| -------------------- | --- | ----------- | ------------ | -------- |
| ID, left             | 0   | UP          | not detected | 4        |
| ID, right            | 1   | UP          | not detected | 4        |
| Orientation, left    | 199 | LEFT        | not detected | 4        |
| Orientation, right   | 199 | RIGHT       | not detected | 4        |
| Color, red           | 2   | UP          | red          | 3        |
| Color, blue          | 2   | UP          | blue         | 2        |
| Full course          | 32  | DOWN        | not detected | 4        |

- The 25 readings gave the same values within each scene. Only the two color scenes
  have a colored border.
- The program did not stop with an error.

### Conclusion

The AR marker blocks read ID, orientation, corners, and color from simulator images.
Detected object blocks have still run only on made-up data. The program does not steer
by the markers, so it does not complete the lab.

---

## Control Blocks - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be).
No simulator or car.

### Method

- ruff, black, mypy, and pytest, with the browser tests in one process.
- `control` uses every max speed, slow update time, navigation, and map saving block.
  It runs on the fake car, and on the real library with a fake simulator.
- The fake car runs the slow update in the first frame and then at the set time, as the
  simulator does.

### Observations

- pytest: 410 passed, 0 failed, 0 skipped (371 without a browser, 39 in the browser).
- A slow update time of 0.5 s gave 2 slow updates in 1 s on the fake car.
- With the real library in simulator mode, navigation printed one warning, and the
  program kept driving.

### Conclusion

Every function of the 13 library modules has a block or a listed reason for none. The
navigation and map saving blocks have not run on a car, and the simulator has no
navigation.

---

## Exported Python to Blocks - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, `@lezer/python` 1.1.22, racecar-neo-library
`v0.9.3-bot` (29770be). No simulator or car.

### Method

- ruff, black, mypy, and pytest, with the browser tests in one process.
- Each of the 12 shared Python files is converted to blocks and back.
- 400 random math and logic expressions, up to 4 levels deep, are generated, compared with
  Python's own syntax tree, and converted back.
- 17 lines without a block, and 12 files that the generator did not write.

### Observations

- pytest: 458 passed, 0 failed, 0 skipped (417 without a browser, 41 in the browser).
- All 12 files gave the same Python, byte for byte. Of these, 10 also gave the same blocks.
  `language` holds code that is now shown as blocks, and `lab_blank` stores one empty slot
  in a different way.
- All 400 expressions gave the same blocks.
- The 17 lines stayed Python code. The 12 files were refused with a line number.
- One browser test failed once with the Windows error `ERR_NO_BUFFER_SPACE`, with 0.8 GB of
  memory free. It passed when run again.

### Conclusion

Python that the generator wrote converts to blocks without a change. Python with other
spacing, comments at the end of a line, or a different file layout is refused.

---

## Hand-Written Python to Blocks - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, `@lezer/python` 1.1.22, racecar-neo-library
`v0.9.3-bot` (29770be). No simulator or car.

### Method

- ruff, black, mypy, and pytest, with the browser tests in one process.
- A hand-written program is converted to blocks and back. Both versions run on the fake car
  with the same buttons.
- Each shared Python file is rewritten by Python's own formatter, then converted.
- Eleven files of the outreach labs are converted twice. The results for seven labs are
  compared with the originals through Python's own syntax tree.

### Observations

- pytest: 497 passed, 0 failed, 0 skipped (456 without a browser, 41 in the browser).
- The hand-written program drove and printed the same in both versions.
- Labs A, B, C, D, F, G, and I, the template, the demo, and the grand prix file converted.
  The second conversion gave the same blocks.
- The seven labs kept their meaning. The only new lines give `None` to a variable that
  `start` sets before any other line reads it.
- Lines with Python code left: 4 in lab B, 4 in lab C, 3 in lab D, 14 in lab F, 10 in
  lab G, and 0 in the other files.
- The lab E template has empty `if` bodies, so it is not valid Python. It was refused with
  lines 129 and 138.

### Conclusion

Hand-written programs in the lab file structure convert to blocks with the same behavior.
Labs F and G have the most Python code without a block.

---

## Lab Programs in Both Forms - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be),
RacecarSim v2.9.6. No car.

### Method

- Hand-written programs for labs A to I are converted to blocks, and the blocks to Python.
- Labs A to C run on the fake car in both forms.
- Labs D to I run in the simulator's autograder in both forms, at normal speed.
- Both forms of labs D to I get the same recorded camera, lidar, and motion data. Every
  command and printed line is compared.
- ruff, black, mypy, and pytest.

### Observations

- pytest: 498 passed, 0 failed, 0 skipped (457 without a browser, 41 in the browser).
- Labs D to I: full points in every scene in both forms. Labs H and I repeated this in
  three runs of the Python form and two of the block form.
- One run of the Python form of lab D lost 3 points on the spiral while tests ran on the
  same PC. Two later runs with no other load had full points.
- Recorded data: the same commands and text on 600 to 1188 frames per lab.
- Labs A to C drove the same. Lab C prints `1` after conversion where the original
  prints `1.0`.
- A comment below an `elif` went into the wrong stack. It now stays with the code around
  the `if`.
- Python code left without a block: 4 pieces in lab A, 4 in B, 9 in C, 0 in D, 7 in E,
  19 in F, 15 in G, 6 in H, and 4 in I.

### Conclusion

The conversion keeps the driving of all nine programs. Labs F and G have the most Python
code without a block.

---

## Code Without a Block - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be). No
simulator or car.

### Method

- ruff, black, mypy, and pytest.
- `tests/cases/handwritten/kept_code.py` has code without a block in every part of a
  program. Each of its lines is looked for in the result. Both forms run on the fake car.
- Random programs with code outside the functions, local names, and text over several lines
  are converted. Both forms run on the fake car, up to the first error.
- The lab A to I programs are converted again.

### Observations

- pytest: 551 passed, 0 failed, 0 skipped (509 without a browser, 42 in the browser).
- No line of `kept_code.py` was lost. Four lines are written in another way, such as `else`
  and `if` for `elif`.
- Random programs: 340 of 340 printed and drove the same in both forms. More than half of
  the 300 extra ones stop with a Python error, which was the same in both forms.
- The nine lab programs gave the same Python as in the entry above.

### Conclusion

A program with the required lines converts without a lost line, except when it runs code
after `rc.go()`, gives other functions to `rc.set_start_update`, or runs `start` or
`update` itself while the file loads. Those files are refused with the line.

---

## Python Files in the Test Editor - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, Blockly 13.5.1, Playwright 1.60.0 with headless
Chromium. No simulator or car.

### Method

- ruff, black, mypy, and pytest.
- Each shared and hand-written Python file is opened in the editor. The program, the list of
  code without a block, and the exported Python are compared with the converter.
- axe-core runs with the list on the page, in light and dark themes.
- The lab A to I programs are opened in the editor.

### Observations

- pytest: 584 passed, 0 failed, 0 skipped (509 without a browser, 75 in the browser).
- The editor and the converter gave the same results for all 14 files.
- axe-core: 0 violations.
- The nine lab programs opened without a problem in 0.1 to 0.4 s each. The exported Python
  was the same as in the simulator runs above.
- The block for code at the top covered the functions in a lab file. Columns now use the
  width of their blocks, and no stacks overlap in the 14 files.

### Conclusion

A lab file opens as blocks in the test editor, with the same result as the converter.

---

## Blocks for the Lab Files - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be),
RacecarSim v2.9.6. No car.

### Method

- ruff, black, mypy, and pytest.
- The lab A to I programs are converted with the new blocks. Both forms get the same buttons
  (A to C) or the same recorded camera, lidar, and motion data (D to I).
- The block form of labs D to I runs in the simulator's autograder.
- 300 texts with quotes, braces, and backslashes are built from blocks and compared with the
  text that they should give.

### Observations

- pytest: 628 passed, 0 failed, 0 skipped (550 without a browser, 78 in the browser).
- Pieces of Python code left inside the stacks and starting values:

| Lab    | A  | B  | C  | D   | E   | F   | G   | H   | I   |
| ------ | -- | -- | -- | --- | --- | --- | --- | --- | --- |
| Before | 4  | 4  | 9  | 0   | 7   | 19  | 15  | 6   | 4   |
| After  | 0  | 0  | 0  | 0   | 0   | 1   | 0   | 0   | 0   |
| Blocks | 23 | 33 | 83 | 193 | 185 | 156 | 166 | 272 | 174 |

- The piece that is left is a list in parentheses, `(RED, GREEN, BLUE)`.
- Both forms gave the same commands and text in labs A, B, and D to I. Lab C drove the same,
  and prints `1` where the original prints `1.0`.
- Autograder, block form: full points in every scene of labs D to H, one run each.
- Lab I lost points in 3 of 5 runs, in both forms. The program turned into a wall during a gap in the
  lidar scan, and was too fast in one corner. After a change to the program, 5 of 5 runs had
  full points, 3 in the block form and 2 in the Python form.
- The shared Lab D case with its placeholder step times got 2, 0, 0, and 0 of 5 points, and used
  up the time limit in all four scenes.

### Conclusion

Every lab program converts to blocks, with one piece of code left in lab F.

---

## Block Pictures - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, Blockly 13.5.1, Chromium from Playwright 1.60.0.

### Method

- ruff, black, mypy, and pytest.
- `scripts/export_pictures.py` saves pictures of nine lab programs with 23 to 272 blocks.

### Observations

- pytest: 631 passed, 0 failed, 0 skipped (550 without a browser, 81 in the browser).
- The nine pictures took 26 s. The largest is 10002 by 12796 pixels and 5.7 MB.
- The light and dark themes gave the same file. The program was unchanged after the export.

### Conclusion

A picture shows every block of a program, also in a small window.

---

## Library Calls in Both Versions - 2026-12-28

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.3-bot` (29770be). No
simulator or car.

### Method

- ruff, black, mypy, and pytest.
- The Python of every block, with its support code, is compared with the library's shared
  classes, `simulation/`, and `real/`: function names, arguments, and `support`.
- Four blocks with a mistake are given to the same tests.

### Observations

- pytest: 1009 passed, 0 failed, 0 skipped (928 without a browser, 81 in the browser).
- Every library call of the 157 blocks exists in both versions and fits its arguments.
- One difference between the versions: `set_update_slow_time` names its argument `time` on
  the car and `update_slow_time` in the simulator. Blocks pass it by position.
- The tests refused all four blocks with a mistake.

### Conclusion

Blocks reach the simulator and the car only through library calls that both versions have.

---

## Else-If Branches and Optional Arguments - 2026-12-30

### Setup

Windows 11, Node.js 22, Python 3.9, Blockly 13.5.1, headless Chromium from Playwright 1.60.0,
racecar-neo-library `v0.9.3-bot`. No simulator or car.

### Method

- ruff, black, mypy, and pytest.
- Three test blocks with optional arguments, in `tests/optional_blocks.json`. Calls with
  83 choices and orders of these arguments are turned into blocks.
- Nine lab programs are converted with v0.3.0 and with this version, and their Python syntax
  trees are compared.

### Observations

- pytest: 1043 passed, 0 failed, 0 skipped (953 without a browser, 90 in the browser).
- All nine lab programs have the same syntax tree as before. Five of them have new `elif` lines.
- Undo lost the blocks of a removed branch while the editor used Blockly's own mutation event. The
  editor has its own event now, and undo and redo give the same program.

### Conclusion

State machines stay flat in blocks and in Python. No released block has optional arguments yet.

---

## AR Marker Colors and Library v0.9.4 - 2026-12-31

### Setup

Windows 11, Node.js 22, Python 3.9, racecar-neo-library `v0.9.4-bot` (6833aa0), a test build
of RacecarSim v2.9.7 with the same library files. No car.

### Method

- ruff, black, mypy, and pytest.
- The block form of the solutions for labs D to I runs in the simulator's autograder at
  normal speed. Lab D runs three times, the others once.
- The block form of labs A to C runs in Demo World for 25 seconds each. Without a gamepad
  there, the buttons and driving of labs B and C run on the fake car.
- Five programs saved by the Instructions page of the driver are opened and saved in the test
  editor. Their Python is compared with the Python of the page.

### Observations

- pytest: 1061 passed, 0 failed, 0 skipped (968 without a browser, 93 in the browser).
- Labs E to I: full points in every trial. No error in a log of any lab.
- Lab D: 17.5, 20, and 17 of 20 points. The maze fell short in the first run and the hallway in
  the third. The program drives by time only.
- Labs A to C start and run. Buttons and driving of labs B and C are not tested in the
  simulator.
- All five programs of the Instructions page keep their content, and the Python is equal.

### Conclusion

The blocks match library `v0.9.4-bot`. The color blocks have not run on a car.

---

## Editor Bundle - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium,
racecar-neo-library `v0.9.4-bot` (6833aa0). No simulator or car.

### Method

ruff, black, mypy, and pytest. The bundle tests serve `build/bundle/` under a prefix. They fail on
a request to another address, a missing file, or a console error.

### Observations

- pytest: 1074 passed, 0 failed, 0 skipped (968 without a browser, 106 in the browser).
- Every saved case gives the same Python as the converter command.
- Two read-only views on one page keep their programs after clicks and the Delete key.
- Scripts: 191 KB for the converter, 896 KB more for the editor, before compression.

### Conclusion

The bundle works without internet in Chromium. It has not run in Safari, on a tablet, or on a car.

---

## Modules Program Blocks - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium,
racecar-neo-library `v0.9.4-bot` (6833aa0). No simulator or car.

### Method

`python scripts/check.py`. One test runs `tests/cases/valid/modules.py` on the library for 120
frames against the fake simulator. Browser tests press the **+** button by mouse and keyboard, then
undo, copy, collapse, save, and reopen.

### Observations

- pytest: 1118 passed, 0 failed, 0 skipped.
- The lines around the states of a Modules export open with no code block. The Python differs only
  in empty lines.
- The Python of the earlier cases did not change.

### Conclusion

Five `racecar_modules` functions have blocks. Line Follow has not run in RacecarSim or on a car.

---

## Modules Behavior Blocks - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium,
racecar-neo-library `v0.9.4-bot` (6833aa0). No simulator or car.

### Method

ruff, black, mypy, and pytest in two halves with four workers each. One test runs
`tests/cases/valid/modules_behaviors.py` on the library against the fake simulator and presses
button A nine times, which goes through every state.

### Observations

- pytest without a browser: 1042 passed, 0 failed.
- pytest in the browser: 119 passed, 3 failed. The three tests expected no problem for a behavior
  without `begin Modules pass`. After a change to these tests, their file passed: 10 of 10.
- A call that the Modules app breaks into lines opens as a block, and comes back on one line.

### Conclusion

Every behavior except `waypoint_follow` has a block. None has run in RacecarSim or on a car.

---

## Modules Check and Action Blocks - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium,
racecar-neo-library `v0.9.4-bot` (6833aa0). No simulator or car.

### Method

ruff, black, mypy, and pytest in two halves with four workers each. The five Modules cases run on
the library against the fake simulator.

### Observations

- pytest in the browser: 132 passed, 0 failed.
- pytest without a browser: 1181 passed, 4 failed. The four failures were in tests: a wrong index,
  an action used as a value in two samples, and a gamepad test that read the input of a Modules
  check. After changes to these tests, their folders passed: 1016 of 1016.
- The Stop and Go and Actions programs open with no code block. Their Python differs only in empty
  lines.

### Conclusion

Every function of `racecar_modules` except `waypoint_follow` has a block. The car-only blocks have
not run on a car.

---

## Map Point Blocks - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium,
racecar-neo-library `v0.9.4-bot` (6833aa0). No simulator or car.

### Method

ruff, black, mypy, and pytest in two halves with four workers each. One test reads the points that
`Nav.follow` gets on the fake car.

### Observations

- pytest without a browser: 1224 passed, 0 failed.
- pytest in the browser: 140 passed, 0 failed.
- The Waypoints program opens with no code block. Its Python differs only in empty lines.

### Conclusion

Every function of `racecar_modules` has a block. Navigation has not run on a car.

---

## Stacked List Rows - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium. No simulator or car.

### Method

ruff, black, mypy, and pytest in two halves. Browser tests compare the positions of list items after
opening a file, changing the number of items, and undo.

### Observations

- pytest without a browser: 1224 passed, 0 failed.
- pytest in the browser: 141 passed, 2 failed. The two tests also counted the blocks in the closed
  toolbox. After a change to these tests, their file passed: 16 of 16.
- The picture of the map points sample is 1604 pixels wide, and was 3870 before.

### Conclusion

Lists of map points and drive steps grow down instead of to the side.

---

## Modules and Navigation Text - 2026-12-31

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium. No simulator or car.

### Method

ruff, black, mypy, and pytest in two halves, after changes to block labels and messages.

### Observations

- pytest without a browser: 1224 passed, 0 failed.
- pytest in the browser: 143 passed, 0 failed.

### Conclusion

The new labels do not change the Python of any test case.

---

## Driver Exports as Blocks - 2027-01-01

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium. Exporter
`module_code.to_python` from racecar_neo_ros2_driver `v0.9.4` and from its v0.9.5 work.
No simulator or car.

### Method

Generated 1189 Modules programs with random settings, and the shipped Stop and Go program. Each
export went through the bundle's converter to blocks and back. The comparison used the syntax trees,
without unused `global` names and an LED color equal to the default. ruff, black, mypy, and pytest
in two halves, one after the other.

### Observations

- The exports call all 36 functions of `racecar_modules`. 1190 of 1190 opened without kept code and
  kept their meaning. Both versions of the exporter wrote the same Python.
- pytest without a browser: 1224 passed, 0 failed.
- pytest in the browser: 144 passed, 0 failed.

### Conclusion

Python from the driver's Modules app opens as blocks in the bundle.

---

## Modules Blocks in RacecarSim - 2027-01-01

### Setup

Windows 11, Python 3.9, racecar-neo-library `v0.9.4-bot`, and a pre-release build of RacecarSim
v2.9.8. No car.

### Method

Four exported programs, one at a time, for about 40 s each. A script pressed A and moved the left
stick. Each run recorded the program's state, the commands, the car's path, and screenshots.

### Observations

| Program | Level | States | Units driven |
| --- | --- | --- | --- |
| Drive steps, manual drive, safety check | Warehouse | `Wait`, `Steps`, `Manual`, `Near`, `Wait` | 3.5 |
| Line Follow, blue line | Lab 2a | `Line`, `Lost` | 6.5 |
| Wall Follow, both modes | Long Hallway Sandbox | `Open`, `Same` | 31.2 |
| Marker Follow | Lab 5 | `Look`, `Follow` | 0.9 |

- No program stopped or printed a Python error.
- The drive steps took 4.0 s, as set. `Near` ended after 3.0 s, as set.
- Marker Follow stopped the car in front of the marker.
- Wall Follow with the default settings hit a wall at a right-angle bend in Lab 4b after 6.4 units,
  and left the course at the first bend in Lab I.
- Line Follow without a hue range took an orange cone for a line in Lab 2a.

### Conclusion

The exported Modules programs run in the simulator. Wall Follow needs other settings for sharp bends.
Car Follow, Waypoint Follow, image capture, and recording still need a run on a car.

---

## Keyboard Focus After a Drop - 2027-01-02

### Setup

Windows 11, Node.js 22.24.0, Python 3.9, Blockly 13.5.1, headless Chromium.

### Method

`test_settings_by_keyboard` failed once in CI (Python 3.9, Ubuntu 24.04). A copy of this test ran with
late timers and frames: 7 settings, 8 runs each, before and after the change in `src/editor/focus.ts`.

### Observations

- Before: 37 of 56 runs failed. The dropped block lost the focus when Blockly reordered its elements
  in the next frame.
- After: 56 of 56 runs passed.
- pytest without a browser: 1224 passed, 0 failed.
- pytest in the browser: 145 passed, 0 failed.

### Conclusion

A dropped block keeps the keyboard focus, also when frames are late.
