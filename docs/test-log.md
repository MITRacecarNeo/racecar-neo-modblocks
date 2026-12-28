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
