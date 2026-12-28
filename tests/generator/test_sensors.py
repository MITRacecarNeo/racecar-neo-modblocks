"""Sensor and gamepad blocks: the values a program reads."""

import re

import fake_sensors as sensors
import pytest
from fake_car import FRAME, Button, load
from fake_simulator import FakeSimulator
from modblocks import CASES

PROGRAM = CASES / "valid" / "sensors.py"
CONSTANTS = [sensors.WIDTH, sensors.HEIGHT, sensors.MAX_RANGE, sensors.SAMPLES]
MOTION = [
    sensors.SPEED,
    *sensors.ACCELERATION,
    *reversed(sensors.ANGULAR_VELOCITY),
    *sensors.MAGNETIC_FIELD,
    sensors.VOLTAGE,
    sensors.CURRENT,
    FRAME,
]
RC_CHANNELS = [channel / 8 for channel in range(8)]
GAMEPAD = [*sensors.TRIGGERS, *sensors.JOYSTICKS[0], *sensors.JOYSTICKS[1]]


def on_fake_car(capsys: pytest.CaptureFixture[str], button: Button, map_off: bool = False) -> str:
    car, _ = load(PROGRAM.read_text(encoding="utf-8"))
    if map_off:
        car.slam.turn_off()
    capsys.readouterr()
    car.frames(3, press=button)
    return capsys.readouterr().out


def in_fake_simulator(button: Button) -> tuple[list[str], str]:
    """Lines printed by start, and the text printed after them."""
    with FakeSimulator(PROGRAM) as simulator:
        simulator.frames(3, press=button)
        output = re.sub(r"\x1b\[\d*m", "", simulator.exit()).replace("\r\n", "\n")
    body = output.split("to begin...\n")[1].split(">> Exit command")[0]
    lines = body.splitlines()
    return lines[:4], "\n".join(lines[4:])


def numbers(text: str) -> list[float]:
    return [float(line) for line in text.split()]


def test_start_prints_constants(capsys: pytest.CaptureFixture[str]) -> None:
    load(PROGRAM.read_text(encoding="utf-8"))
    assert numbers(capsys.readouterr().out) == CONSTANTS


def test_motion(capsys: pytest.CaptureFixture[str]) -> None:
    assert numbers(on_fake_car(capsys, Button.B)) == pytest.approx(MOTION + RC_CHANNELS)
    constants, output = in_fake_simulator(Button.B)
    assert numbers(" ".join(constants)) == CONSTANTS
    # The simulator has no RC receiver.
    assert numbers(output) == pytest.approx(MOTION + [0] * 8)


def test_gamepad(capsys: pytest.CaptureFixture[str]) -> None:
    for output in (on_fake_car(capsys, Button.Y), in_fake_simulator(Button.Y)[1]):
        *values, released = output.splitlines()
        assert [float(value) for value in values] == GAMEPAD
        assert released == "Y released"


def test_camera_and_lidar(capsys: pytest.CaptureFixture[str]) -> None:
    car = on_fake_car(capsys, Button.A)
    simulator = in_fake_simulator(Button.A)[1]
    for output in (car, simulator):
        assert "[10 20 30]" in output
        assert "[150. 150. 150. ... 150. 150. 150.]" in output
        assert "1.079e+03]" in output
    assert "class_id='cone'" in car
    assert "\n[]\n" in simulator


def test_map(capsys: pytest.CaptureFixture[str]) -> None:
    assert on_fake_car(capsys, Button.X).splitlines() == [
        *("localization", "hallway", "saved"),
        *("0.55", "0.25", "90.0"),
        *("True", "True", "True"),
    ]


def test_no_map(capsys: pytest.CaptureFixture[str]) -> None:
    # No position and no map: the program keeps running, and every place is unknown.
    expected = ["False", "False", "True"]
    assert on_fake_car(capsys, Button.X, map_off=True).splitlines() == ["off", "", "", *expected]
    lines = in_fake_simulator(Button.X)[1].splitlines()
    assert "off" in lines and "failed: not available in RacecarSim" in lines
    assert lines[-3:] == expected
