"""Image, contour, depth, marker, and lidar processing blocks."""

import re

import pytest
from fake_car import load
from fake_simulator import FakeSimulator
from modblocks import CASES

IMAGES = CASES / "valid" / "images.py"
LABS = CASES / "valid" / "labs.py"
LINE_FOLLOW = CASES / "valid" / "line_follow.py"
MARKER_COLORS = CASES / "valid" / "marker_colors.py"
MESSAGES = ["\033[92mready", "\033[93mlow battery", "\033[91mno image", "\033[94mblue"]
# The box in fake_sensors.color_image covers columns 300 to 359; the crop starts at 240.
BOX = ["230", "90", "3481.0"]
NO_GREEN = ["False"]
NEAR = ["150.0", "150.0", "162", "402"]
MARKER = ["7", "UP", "199", "199", "red", "0"]
OBJECT = ["cone", "0.9", "320"]
WALLS = ["270.0", "269.989990234375", "90.0"]


def values(output: str) -> list[str]:
    """Printed lines without the image arrays."""
    return [line for line in output.splitlines() if not re.match(r"\s*(\[|\.\.\.|$)", line)]


def test_on_fake_car(capsys: pytest.CaptureFixture[str]) -> None:
    car, _ = load(IMAGES.read_text(encoding="utf-8"))
    assert values(capsys.readouterr().out) == [f"{text}\033[00m" for text in MESSAGES]
    car.frames(1)
    expected = BOX + NO_GREEN + NEAR + MARKER + OBJECT + WALLS
    assert values(capsys.readouterr().out) == expected


def test_in_fake_simulator() -> None:
    with FakeSimulator(IMAGES) as simulator:
        simulator.frames(1)
        output = simulator.exit()
    # The simulator has no object detection.
    found = [line for line in values(output) if "\033" not in line]
    assert found[-len(BOX + NO_GREEN + NEAR + MARKER + WALLS) :] == (
        BOX + NO_GREEN + NEAR + MARKER + WALLS
    )


def test_marker_colors(capsys: pytest.CaptureFixture[str]) -> None:
    car, _ = load(MARKER_COLORS.read_text(encoding="utf-8"))
    car.frames(1)
    assert capsys.readouterr().out.splitlines() == ["red", "orange"]
    with FakeSimulator(MARKER_COLORS) as simulator:
        simulator.frames(1)
        output = simulator.exit()
    assert [line for line in values(output) if "\033" not in line][-2:] == ["red", "orange"]


def test_line_follow() -> None:
    car, _ = load(LINE_FOLLOW.read_text(encoding="utf-8"))
    car.frames(1)
    # The box center is column 330 of 640.
    assert car.log == [(0.5, 330 / 320 - 1)]
    car.camera.off = True
    car.frames(1)
    assert car.log[1] == car.log[0]


LABS_START = [
    "-----|-------------------------- : offset = 0.5",
    "=" * 40,
    "Offset 0.5, {twice}: 1.0",
    "Squared: 0.25 Negative: -0.5",
]
LABS_UPDATE = ["Center: (10, 330) Row: 10", "Closest: 0.9900000095367432 Ahead: 540.0"]


def test_blocks_from_the_lab_files(capsys: pytest.CaptureFixture[str]) -> None:
    car, _ = load(LABS.read_text(encoding="utf-8"))
    car.frames(1)
    assert capsys.readouterr().out.splitlines() == LABS_START + LABS_UPDATE
    assert car.log == [(0.25, -0.5)]
    car.camera.off = True
    car.frames(1)
    assert capsys.readouterr().out.splitlines() == ["No image", LABS_UPDATE[1]]
    with FakeSimulator(LABS) as simulator:
        simulator.frames(1)
        output = simulator.exit()
    assert "\n".join(LABS_START + LABS_UPDATE) in output.replace("\r\n", "\n")
