"""Behavior of the generated Lab D program on the fake car."""

import pytest
from fake_car import FRAME, Button, FakeCar, load
from modblocks import CASES

Steps = list[tuple[float, float, float]]

# (seconds, speed, angle) for each obstacle, as set in lab_d.blocks.json. The values are
# placeholders that do not complete the course.
ZIGZAG: Steps = [(3.5, 0.5, 0), (1.2, 0.5, 1), (1.8, 0.5, 0), (1.2, 0.5, -1), (2.5, 0.5, 0)]
SPIRAL: Steps = [
    (4, 0.6, 0),
    (1, 0.6, 1),
    (5.5, 0.6, 0),
    (1, 0.6, 1),
    (4.2, 0.6, 0),
    (1.3, 0.6, 1),
    (3, 0.6, 0),
    (1.2, 0.6, 1),
    (2, 0.6, 0),
]
HALLWAY: Steps = [
    (1.5, 0.5, 0.1),
    (1.5, 0.5, -0.1),
    (1.2, 0.5, -0.3),
    (1.2, 0.5, 0.3),
    (1.2, 0.5, 0.4),
    (1.2, 0.5, -0.4),
    (1, 0.5, -0.5),
    (1, 0.5, 0.5),
    (1, 0.5, 0.6),
    (1, 0.5, -0.6),
    (0.9, 0.5, -0.2),
    (0.9, 0.5, 0.2),
    (1.5, 0.5, 0),
]
MAZE: Steps = [
    (9, 0.5, 0),
    (1.3, 0.5, -1),
    (5.5, 0.5, 0),
    (1.3, 0.5, -1),
    (0.2, 0.5, 0),
    (1.4, 0.5, -1),
    (3.5, 0.5, 0),
    (2.6, 0.5, 1),
    (1.5, 0.5, 0),
    (1.3, 0.5, -1),
    (2, 0.5, 0),
    (1.3, 0.5, 1),
    (0.4, 0.5, 0),
    (1.3, 0.5, 1),
    (2, 0.5, 0),
    (1.4, 0.5, -1),
    (0.5, 0.5, 0),
    (1.3, 0.5, -1),
    (6, 0.5, 0),
]


@pytest.fixture
def car() -> FakeCar:
    return load((CASES / "valid" / "lab_d.py").read_text(encoding="utf-8"))[0]


def assert_steps(car: FakeCar, steps: Steps) -> None:
    driven = car.steps()
    assert [step[1:] for step in driven] == [step[1:] for step in steps] + [(0, 0)]
    for (seconds, *_), (target, *_) in zip(driven, steps):
        assert seconds == pytest.approx(target, abs=1.5 * FRAME)


def test_no_button_keeps_car_stopped(car: FakeCar) -> None:
    car.frames(10)
    assert set(car.log) == {(0, 0)}


@pytest.mark.parametrize(
    ("button", "steps"),
    [(Button.A, ZIGZAG), (Button.B, SPIRAL), (Button.X, HALLWAY), (Button.Y, MAZE)],
    ids=["zigzag", "spiral", "hallway", "maze"],
)
def test_obstacle(car: FakeCar, button: Button, steps: Steps) -> None:
    car.frames(int(sum(step[0] for step in steps) / FRAME) + 60, press=button)
    assert_steps(car, steps)


def test_new_press_replaces_steps(car: FakeCar) -> None:
    car.frames(30, press=Button.A)
    car.log.clear()
    car.frames(1200, press=Button.X)
    assert_steps(car, HALLWAY)


def test_restart_clears_steps(car: FakeCar) -> None:
    car.frames(30, press=Button.A)
    car.start()
    car.log.clear()
    car.frames(10)
    assert set(car.log) == {(0, 0)}


def test_language_case(capsys: pytest.CaptureFixture[str]) -> None:
    source = (CASES / "valid" / "language.py").read_text(encoding="utf-8")
    car, names = load(source)
    assert capsys.readouterr().out == 'quote " backslash \\ newline \n {count} caf\u00e9\n0\n0\n'
    # The slow update runs in the first frame, then once per second.
    car.frames(1)
    assert len(capsys.readouterr().out.splitlines()) == 1
    for expected in (1, 2, 3, 0):
        car.frames(1, press=Button.LB)
        assert names["count"] == expected
    assert capsys.readouterr().out == "3\n"
    car.frames(1, press=Button.LB)
    assert names["count"] == 1
    car.frames(round(1 / FRAME))
    assert names["count"] == 0
