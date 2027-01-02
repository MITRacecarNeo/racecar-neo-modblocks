"""Stand-in for racecar_core that runs a generated program frame by frame."""

import importlib.util
import sys
import types
from enum import IntEnum
from itertools import groupby
from typing import Any, Callable, Optional

import fake_sensors as sensors
import numpy as np
from modblocks import LIBRARY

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


class Side(IntEnum):
    LEFT = 0
    RIGHT = 1


class Controller:
    Button = Button
    Trigger = Side
    Joystick = Side

    def __init__(self) -> None:
        self.held: set[IntEnum] = set()
        self.last_held: set[IntEnum] = set()

    def is_down(self, button: IntEnum) -> bool:
        return button in self.held

    def was_pressed(self, button: IntEnum) -> bool:
        return button in self.held - self.last_held

    def was_released(self, button: IntEnum) -> bool:
        return button in self.last_held - self.held

    def get_trigger(self, trigger: IntEnum) -> float:
        return sensors.TRIGGERS[trigger]

    def get_joystick(self, joystick: IntEnum) -> tuple[float, float]:
        return sensors.JOYSTICKS[joystick]


class Camera:
    def __init__(self) -> None:
        self.off = False

    def get_color_image(self) -> Any:
        return None if self.off else sensors.color_image()

    def get_depth_image(self) -> Any:
        return sensors.depth_image()

    def get_width(self) -> int:
        return sensors.WIDTH

    def get_height(self) -> int:
        return sensors.HEIGHT

    def get_max_range(self) -> float:
        return sensors.MAX_RANGE


class Lidar:
    def get_samples(self) -> Any:
        return sensors.SCAN.copy()

    def get_num_samples(self) -> int:
        return sensors.SAMPLES


class Physics:
    def get_linear_acceleration(self) -> Any:
        return np.array(sensors.ACCELERATION)

    def get_angular_velocity(self) -> Any:
        return np.array(sensors.ANGULAR_VELOCITY)

    def get_magnetic_field(self) -> Any:
        return np.array(sensors.MAGNETIC_FIELD)

    def get_encoder_speed(self) -> float:
        return sensors.SPEED

    def get_battery_voltage(self) -> float:
        return sensors.VOLTAGE

    def get_battery_current(self) -> float:
        return sensors.CURRENT

    def get_rc_channels(self) -> Any:
        return np.arange(8) / 8


def library_module(name: str) -> Any:
    """An interface module of the pinned library, for the data classes it defines."""
    spec = importlib.util.spec_from_file_location(f"library_{name}", LIBRARY / f"{name}.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Vision:
    def __init__(self) -> None:
        self.detections = [library_module("vision").Detection("cone", 0.9, (320, 240, 40, 60))]

    def get_detections(self) -> list[Any]:
        return self.detections


class Slam:
    """A 2 m by 1 m map with its corner at 0, 0; free except for a wall at x 1 m."""

    def __init__(self) -> None:
        data = np.zeros((10, 20), np.int8)
        data[:, 10] = 100
        self.map: Any = library_module("slam").OccupancyMap(20, 10, 0.1, (0.0, 0.0), data)
        self.pose: Optional[tuple[float, float, float]] = (0.55, 0.25, 90.0)
        self.save_status = "saved"

    def turn_off(self) -> None:
        self.map = self.pose = None

    def get_mode(self) -> str:
        return "localization" if self.map else "off"

    def get_map_name(self) -> str:
        return "hallway" if self.map else ""

    def is_localized(self) -> bool:
        return self.pose is not None

    def get_pose(self) -> Optional[tuple[float, float, float]]:
        return self.pose

    def get_map(self) -> Any:
        return self.map

    def save_map(self) -> None:
        self.save_status = "saving"

    def get_save_status(self) -> str:
        return self.save_status if self.map else ""


class Display:
    """Keeps what a program shows; accepts only what the car accepts."""

    def __init__(self) -> None:
        self.screen: list[tuple[str, float]] = []
        self.matrix = np.zeros((8, 24), np.uint8)
        self.text = ""

    def show_color_image(self, image: Any) -> None:
        assert image.shape == (sensors.HEIGHT, sensors.WIDTH, 3)
        self.screen.append(("color", 0))

    def show_depth_image(self, image: Any, max_depth: int = 1000, points: Any = ()) -> None:
        assert image.shape == (sensors.HEIGHT, sensors.WIDTH)
        self.screen.append(("depth", max_depth))

    def show_lidar(
        self, samples: Any, radius: int = 128, max_range: int = 1000, highlighted_samples: Any = ()
    ) -> None:
        assert len(samples) == sensors.SAMPLES
        self.screen.append(("lidar", max_range))

    def set_matrix(self, matrix: Any) -> None:
        self.matrix = np.array(matrix, np.uint8)
        assert self.matrix.shape == (8, 24)

    def get_matrix(self) -> Any:
        return self.matrix

    def new_matrix(self) -> Any:
        return np.zeros((8, 24), np.uint8)

    def show_text(self, text: str, scroll_speed: float = 2.0) -> None:
        # The car's text message takes no other type.
        assert isinstance(text, str)
        self.text = text


class Led:
    def __init__(self) -> None:
        self.pixels: list[tuple[int, int, int]] = [(9, 9, 9)] * sensors.LEDS

    def get_num_pixels(self) -> int:
        return sensors.LEDS

    def set_pixel(self, index: int, color: tuple[int, int, int]) -> None:
        self.pixels[index] = color

    def set_color(self, color: tuple[int, int, int]) -> None:
        self.pixels = [color] * sensors.LEDS

    def set_pixels(self, colors: list[tuple[int, int, int]]) -> None:
        self.pixels[: len(colors)] = colors

    def clear(self) -> None:
        self.set_color((0, 0, 0))

    def get_pixels(self) -> list[tuple[int, int, int]]:
        return list(self.pixels)


class Telemetry:
    def __init__(self) -> None:
        self.names: tuple[str, ...] = ()
        self.rows: list[tuple[Any, ...]] = []
        self.graphs = 0

    def declare_variables(self, *names: str) -> None:
        self.names = self.names or names

    def record(self, *values: Any) -> None:
        assert len(values) == len(self.names)
        self.rows.append(values)

    def visualize(self) -> None:
        self.graphs += 1


class Nav:
    """Keeps the goals it gets. A test sets the status to end one."""

    OFF = "off"
    IDLE = "idle"
    NAVIGATING = "navigating"
    WAITING = "waiting"
    LOST = "lost"
    PAUSED = "paused"
    ARRIVED = "arrived"
    FAILED = "failed"
    STALLED = "stalled"
    CANCELED = "canceled"

    def __init__(self) -> None:
        self.status = self.IDLE
        self.goals: list[tuple[Any, ...]] = []

    def _begin(self, *goal: Any) -> bool:
        if self.is_active():
            return False
        self.goals.append(goal)
        self.status = self.NAVIGATING
        return True

    def go_to(self, x: float, y: float, heading: Optional[float] = None) -> bool:
        return self._begin(x, y, heading)

    def move(self, distance: float) -> bool:
        return self._begin(distance)

    def follow(self, points: Any, speed: Optional[float] = None) -> bool:
        return self._begin(points, speed)

    def get_waypoint(self) -> int:
        return 0

    def run_mission(self, name: str) -> bool:
        return name in self.get_missions() and self._begin(name)

    def get_missions(self) -> list[str]:
        return ["loop"]

    def cancel(self) -> None:
        if self.is_active():
            self.status = self.CANCELED

    def is_active(self) -> bool:
        return self.status in (self.NAVIGATING, self.WAITING, self.LOST, self.PAUSED)

    def get_status(self) -> str:
        return self.status

    def get_distance_left(self) -> Optional[float]:
        return 1.5 if self.is_active() else None

    def get_path(self) -> list[tuple[float, float]]:
        return [(0.0, 0.0), (2.0, 1.0)] if self.is_active() else []


class Drive:
    def __init__(self, nav: "Nav") -> None:
        self.command: tuple[float, float] = (0, 0)
        self.max_speed = 0.25
        self.nav = nav

    def set_speed_angle(self, speed: float, angle: float) -> None:
        assert -1.0 <= speed <= 1.0
        assert -1.0 <= angle <= 1.0
        self.command = (0, 0) if self.nav.is_active() else (speed, angle)

    def set_max_speed(self, max_speed: float = 0.25) -> None:
        assert 0.0 <= max_speed <= 1.0
        self.max_speed = max_speed

    def stop(self) -> None:
        self.set_speed_angle(0, 0)


class FakeCar:
    def __init__(self) -> None:
        self.controller = Controller()
        self.nav = Nav()
        self.drive = Drive(self.nav)
        self.camera = Camera()
        self.lidar = Lidar()
        self.physics = Physics()
        self.vision = Vision()
        self.slam = Slam()
        self.display = Display()
        self.led = Led()
        self.telemetry = Telemetry()
        self.log: list[tuple[float, float]] = []
        self.start: Callable[[], None] = lambda: None
        self.update: Callable[[], None] = lambda: None
        self.update_slow: Optional[Callable[[], None]] = None
        self.running = False
        self.slow_time = 1.0
        self.slow_counter = 0.0

    def set_update_slow_time(self, time: float = 1.0) -> None:
        self.slow_time = time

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
        """Run frames; press is held down for the first one only."""
        self.controller.last_held = set()
        for i in range(count):
            self.controller.held = {press} if press is not None and i == 0 else set()
            self.update()
            if self.update_slow:
                self.slow_counter -= FRAME
                if self.slow_counter < 0:
                    self.update_slow()
                    self.slow_counter = self.slow_time
            self.controller.last_held = self.controller.held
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
    modules = {"racecar_core": module, "racecar_utils": library_module("racecar_utils")}
    previous = {name: sys.modules.get(name) for name in modules}
    sys.modules.update(modules)
    try:
        exec(compile(source, "program.py", "exec"), names)
    finally:
        for name, original in previous.items():
            if original is None:
                del sys.modules[name]
            else:
                sys.modules[name] = original
    assert car.running
    return car, names
