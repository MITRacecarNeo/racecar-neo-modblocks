"""Max speed, slow update time, navigation, and map saving blocks."""

import re

import pytest
from fake_car import FRAME, Button, FakeCar, load
from fake_simulator import FakeSimulator
from modblocks import CASES

PROGRAM = CASES / "valid" / "control.py"
HALF_SECOND = round(0.5 / FRAME)


@pytest.fixture
def car() -> FakeCar:
    return load(PROGRAM.read_text(encoding="utf-8"))[0]


def test_start(capsys: pytest.CaptureFixture[str]) -> None:
    car, _ = load(PROGRAM.read_text(encoding="utf-8"))
    assert car.drive.max_speed == 0.5
    assert car.slow_time == 0.5
    assert capsys.readouterr().out == "['loop']\n"


@pytest.mark.parametrize(
    ("button", "goal"),
    [
        (Button.A, (2, 1, None)),
        (Button.B, (2, 1, 90)),
        (Button.X, (-1,)),
        (Button.Y, ("loop",)),
    ],
)
def test_goal(car: FakeCar, button: Button, goal: tuple[object, ...]) -> None:
    car.frames(2, press=button)
    assert car.nav.goals == [goal]
    # The car ignores drive blocks while a goal has the driving.
    assert car.log == [(0, 0)] * 2
    car.nav.status = car.nav.ARRIVED
    car.frames(1)
    assert car.log[-1] == (0, 0)


def test_no_goal(car: FakeCar, capsys: pytest.CaptureFixture[str]) -> None:
    capsys.readouterr()
    car.frames(2)
    assert car.log == [(0.5, 0)] * 2
    assert capsys.readouterr().out == "['idle', 0]\n"


def test_slow_update_during_goal(car: FakeCar, capsys: pytest.CaptureFixture[str]) -> None:
    capsys.readouterr()
    car.frames(2 * HALF_SECOND, press=Button.A)
    lines = capsys.readouterr().out.splitlines()
    assert lines == ["['navigating', 1.5]", "[(0.0, 0.0), (2.0, 1.0)]"] * 2


def test_cancel_and_save(car: FakeCar, capsys: pytest.CaptureFixture[str]) -> None:
    car.frames(1, press=Button.A)
    capsys.readouterr()
    car.frames(1, press=Button.LB)
    assert car.nav.status == car.nav.CANCELED
    assert capsys.readouterr().out == "saving\n"
    assert car.log[-1] == (0.5, 0)


def test_on_library() -> None:
    with FakeSimulator(PROGRAM) as simulator:
        assert simulator.max_speed == 0.5
        for button in (Button.A, Button.B, Button.X, Button.Y, Button.LB):
            simulator.frames(1, press=button)
        simulator.frames(2 * HALF_SECOND)
        output = re.sub(r"\x1b\[\d*m", "", simulator.exit())
    # The simulator has no navigation: the program goes on and drives by itself.
    assert "Error" not in output
    assert output.count("rc.nav works only on the car.") == 1
    assert output.count("['off', 0]") == 3
    assert set(simulator.log) == {(0.5, 0)}


def test_map_points() -> None:
    source = (CASES / "valid" / "map_points.py").read_text(encoding="utf-8")
    car, _ = load(source)
    car.frames(2, press=Button.A)
    points = [[2, 1], [4, 1, 90], [4, 3, None, 0.5], [0, -1, 180, 1]]
    assert car.nav.goals == [(points, 0.6)]
    car.nav.status = car.nav.ARRIVED
    car.frames(2, press=Button.B)
    assert car.nav.goals[1:] == [([[1, 2], [3, 4, 90]], None)]
