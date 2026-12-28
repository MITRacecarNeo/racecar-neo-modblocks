"""Stand-in for racecar_core that runs a generated program frame by frame."""

import sys
import types
from enum import IntEnum
from itertools import groupby
from typing import Any, Callable, Optional

FRAME = 1 / 60


class Button(IntEnum):
    A = 0
    B = 1
    X = 2
    Y = 3
    LB = 4
    RB = 5
    LJOY = 6
    RJOY = 7


class Controller:
    Button = Button

    def __init__(self) -> None:
        self.pressed: set[IntEnum] = set()

    def was_pressed(self, button: IntEnum) -> bool:
        return button in self.pressed


class Drive:
    def __init__(self) -> None:
        self.command: tuple[float, float] = (0, 0)

    def set_speed_angle(self, speed: float, angle: float) -> None:
        assert -1.0 <= speed <= 1.0
        assert -1.0 <= angle <= 1.0
        self.command = (speed, angle)

    def stop(self) -> None:
        self.set_speed_angle(0, 0)


class FakeCar:
    def __init__(self) -> None:
        self.controller = Controller()
        self.drive = Drive()
        self.log: list[tuple[float, float]] = []
        self.start: Callable[[], None] = lambda: None
        self.update: Callable[[], None] = lambda: None
        self.update_slow: Optional[Callable[[], None]] = None
        self.running = False

    def get_delta_time(self) -> float:
        return FRAME

    def set_start_update(
        self,
        start: Callable[[], None],
        update: Callable[[], None],
        update_slow: Optional[Callable[[], None]] = None,
    ) -> None:
        self.start, self.update, self.update_slow = start, update, update_slow

    def go(self) -> None:
        self.running = True
        self.start()

    def frames(self, count: int, press: Optional[Button] = None) -> None:
        """Run frames; press is held down as a new press for the first one only."""
        for i in range(count):
            self.controller.pressed = {press} if press is not None and i == 0 else set()
            self.update()
            self.log.append(self.drive.command)

    def steps(self) -> list[tuple[float, float, float]]:
        """Logged commands as (seconds, speed, angle) runs."""
        return [(len(list(group)) * FRAME, *command) for command, group in groupby(self.log)]


def load(source: str) -> tuple[FakeCar, dict[str, Any]]:
    """Run a generated program as __main__ against a new fake car."""
    car = FakeCar()
    module = types.ModuleType("racecar_core")
    module.create_racecar = lambda: car  # type: ignore[attr-defined]
    names: dict[str, Any] = {"__name__": "__main__"}
    previous = sys.modules.get("racecar_core")
    sys.modules["racecar_core"] = module
    try:
        exec(compile(source, "program.py", "exec"), names)
    finally:
        if previous is None:
            del sys.modules["racecar_core"]
        else:
            sys.modules["racecar_core"] = previous
    assert car.running
    return car, names
