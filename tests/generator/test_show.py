"""Screen, dot matrix, LED, and telemetry blocks."""

import shutil
from pathlib import Path

import fake_sensors as sensors
import numpy as np
import pytest
from fake_car import Button, FakeCar, load
from fake_simulator import FakeSimulator
from modblocks import CASES, LIBRARY, convert

PROGRAM = CASES / "valid" / "show.py"
LAST = (1, 2, 3)
LEDS = [(255, 0, 0), (0, 0, 0), LAST, *[(0, 0, 255)] * (sensors.LEDS - 4), LAST]


def pattern(*dots: tuple[int, int]) -> list[list[int]]:
    matrix = np.zeros((8, 24), int)
    for dot in dots:
        matrix[dot] = 1
    rows: list[list[int]] = matrix.tolist()
    return rows


@pytest.fixture
def car() -> FakeCar:
    return load(PROGRAM.read_text(encoding="utf-8"))[0]


def test_start(car: FakeCar) -> None:
    assert car.display.text == "Ready"
    assert set(car.led.pixels) == {(0, 0, 0)}
    assert car.telemetry.names == ("speed", "frame")


def test_screen(car: FakeCar) -> None:
    car.frames(1, press=Button.A)
    assert car.display.screen == [("color", 0), ("depth", 500), ("lidar", 800)]
    car.camera.off = True
    car.frames(1, press=Button.A)
    assert [name for name, _ in car.display.screen[3:]] == ["depth", "lidar"]


def test_matrix_on_fake_car(car: FakeCar) -> None:
    car.frames(1, press=Button.B)
    # The number of frames, sent as text.
    assert car.display.text == "1"
    # The marker in the picture is brighter than the background.
    assert car.display.matrix[3, 5] == 1 and car.display.matrix[0, 0] == 0


def test_leds_on_fake_car(car: FakeCar) -> None:
    car.frames(1, press=Button.X)
    assert car.led.pixels == LEDS


def test_telemetry_on_fake_car(car: FakeCar) -> None:
    car.frames(3, press=Button.Y)
    assert car.telemetry.rows == [(sensors.SPEED, frame) for frame in (1, 2, 3)]
    assert car.telemetry.graphs == 1


def test_messages_to_simulator() -> None:
    with FakeSimulator(PROGRAM) as simulator:
        simulator.frames(1, press=Button.B)
        simulator.frames(1, press=Button.X)
        output = simulator.exit()
    assert "Error" not in output
    assert simulator.texts == ["Ready", "1"]
    shown = [matrix.tolist() for matrix in simulator.matrices]
    assert shown[:2] == [pattern((0, 23)), pattern((7, 0))]
    assert shown[2][3][5] == 1 and shown[2][0][0] == 0
    assert simulator.leds == [[0] * 3 * sensors.LEDS, [part for led in LEDS for part in led]]


def test_telemetry_file(tmp_path: Path) -> None:
    program = tmp_path / f"show_{tmp_path.name}.py"
    shutil.copy(PROGRAM, program)
    with FakeSimulator(program) as simulator:
        simulator.frames(3)
        assert "Error" not in simulator.exit()
    logs = list((LIBRARY.parent / "labs" / "logs").glob(f"*_{program.stem}.*"))
    try:
        assert sorted(path.suffix for path in logs) == [".csv", ".png"]
        rows = next(p for p in logs if p.suffix == ".csv").read_text(encoding="utf-8").split()
        assert rows[0] == "time,speed,frame"
        assert [row.split(",")[1:] for row in rows[1:]] == [["0.625", str(n)] for n in (1, 2, 3)]
    finally:
        for path in logs:
            path.unlink()


def test_list_from_a_variable_is_spread(tmp_path: Path) -> None:
    source = (CASES / "valid" / "minimal.blocks.json").read_text(encoding="utf-8")
    record = (
        '"start": [{"block": "variables.set", "inputs": {"name": "row", "value": [1, 2]}}, '
        '{"block": "telemetry.record", "inputs": {"values": '
        '{"block": "variables.get", "inputs": {"name": "row"}}}}]'
    )
    path = tmp_path / "spread.blocks.json"
    path.write_text(source.replace('"start": []', record), encoding="utf-8")
    assert b"    rc.telemetry.record(*row)" in convert(str(path)).stdout
