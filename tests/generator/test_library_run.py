"""Generated programs on the real library, against a fake simulator."""

from itertools import groupby

import pytest
from fake_car import FRAME, Button, load
from fake_simulator import FakeSimulator
from modblocks import CASES

PROGRAM = CASES / "valid" / "lab_d.py"
# Longer than the longest obstacle, Maze.
FRAMES = 3400
MODULES = sorted(path.stem for path in (CASES / "valid").glob("modules*.py"))


@pytest.mark.parametrize("button", [Button.A, Button.B, Button.X, Button.Y], ids=lambda b: b.name)
def test_same_commands_as_fake_car(button: Button) -> None:
    car, _ = load(PROGRAM.read_text(encoding="utf-8"))
    car.frames(FRAMES, press=button)
    with FakeSimulator(PROGRAM) as simulator:
        simulator.frames(FRAMES, press=button)
        output = simulator.exit()
    # The simulator receives 32-bit numbers, and its delta time is one too.
    driven = [(command, len(list(run)) * FRAME) for command, run in groupby(simulator.log)]
    expected = [(command, len(list(run)) * FRAME) for command, run in groupby(car.log)]
    assert [command for command, _ in driven] == [command for command, _ in expected]
    # The last run is the time left after the steps, not a step.
    for (_, seconds), (_, target) in zip(driven[:-1], expected[:-1]):
        assert seconds == pytest.approx(target, abs=1.5 * FRAME)
    assert "Lab D: A zigzag, B spiral, X hallway, Y maze" in output
    assert "Error" not in output


@pytest.mark.parametrize("name", MODULES)
def test_modules_program_runs(name: str) -> None:
    with FakeSimulator(CASES / "valid" / f"{name}.py") as simulator:
        for _ in range(9):
            simulator.frames(10)
            simulator.frames(10, press=Button.A)
        output = simulator.exit()
    assert simulator.log
    assert "Error" not in output
