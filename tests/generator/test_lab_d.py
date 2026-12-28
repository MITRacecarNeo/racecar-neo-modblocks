"""Behavior of the generated Lab D program on the fake car."""

import pytest
from fake_car import FRAME, Button, FakeCar, load
from modblocks import CASES

Steps = list[tuple[float, float, float]]

# (seconds, speed, angle) for each obstacle, as set in lab_d.blocks.json.
ZIGZAG: Steps = [(4.12, 0.5, 0), (1.47, 0.5, 1), (2.17, 0.5, 0), (1.47, 0.5, -1), (3, 0.5, 0)]
SPIRAL: Steps = [
    (4.78, 0.64, 0),
    (1.15, 0.64, 1),
    (6.07, 0.64, 0),
    (1.15, 0.64, 1),
    (4.72, 0.64, 0),
    (1.17, 0.64, 1),
    (3.25, 0.64, 0),
    (1.13, 0.64, 1),
    (2.25, 0.64, 0),
]
HALLWAY: Steps = [
    (1.8, 0.5, 0.14),
    (1.8, 0.5, -0.14),
    (1.35, 0.5, -0.41),
    (1.35, 0.5, 0.41),
    (1.35, 0.5, 0.47),
    (1.35, 0.5, -0.47),
    (1.23, 0.5, -0.48),
    (1.23, 0.5, 0.48),
    (1.22, 0.5, 0.58),
    (1.22, 0.5, -0.58),
    (1.13, 0.5, -0.35),
    (1.13, 0.5, 0.35),
    (1.6, 0.5, 0),
]
MAZE: Steps = [
    (11.1, 0.46, 0),
    (1.57, 0.46, -1),
    (6.48, 0.46, 0),
    (1.57, 0.46, -1),
    (0.05, 0.46, 0),
    (1.55, 0.46, -1),
    (4.23, 0.46, 0),
    (3.13, 0.46, 1),
    (2.03, 0.46, 0),
    (1.57, 0.46, -1),
    (2.57, 0.46, 0),
    (1.57, 0.46, 1),
    (0.23, 0.46, 0),
    (1.57, 0.46, 1),
    (2.57, 0.46, 0),
    (1.58, 0.46, -1),
    (0.3, 0.46, 0),
    (1.57, 0.46, -1),
    (7.85, 0.46, 0),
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
