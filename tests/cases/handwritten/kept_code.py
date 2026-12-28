"""Code that has no block, in every place where a program can have it."""

import sys
from collections import deque

sys.path.insert(1, "../../library")
import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

# The slowest speed that moves the car
SLOWEST = 0.2
speeds = [0.5, 1]
speeds.append(SLOWEST + 0.1)
count = 0
frames = 0
history = deque(maxlen=3)
rc.drive.set_max_speed(0.5)
LIMIT = rc_utils.clamp(3, 0, 1)
TEXT = """Lines that
    keep their
  own indent"""


class Counter:
    """Counts up."""

    def __init__(self):
        self.value = 0

    def add(self, amount=1):
        self.value += amount
        return self.value


counter = Counter()


def double(value):
    return value * 2


FASTEST = double(0.5)


@staticmethod
def unused():
    pass


# Shows the values
def report():
    count = frames // 10  # A new variable, because there is no global line
    print(f"{count} {counter.value}", TEXT, sep="|")
    message = """One
two
      three"""
    print(message)


def start():
    global first, frames
    first = [n * 2 for n in range(3)]
    frames = 0
    try:
        print(first[5])
    except IndexError as error:
        print("Error:", error)
    finally:
        rc.drive.stop()


def update():
    global frames, first
    frames += 1
    speed, angle = speeds[frames % 3], -0.5
    while True:
        angle += 0.25  # Up to the limit
        if angle > 0:
            break
    if rc.controller.was_pressed(rc.controller.Button.A):
        # Keeps the last three
        history.append(counter.add(amount=2))
        report()
    elif not first:
        pass
    else:
        with NOTHING as _:
            first = first[1:] or [1]
    assert frames > 0, "No frames"
    rc.drive.set_speed_angle(min(speed, LIMIT, FASTEST), angle)


class Nothing:
    def __enter__(self):
        return self

    def __exit__(self, *rest):
        return False


NOTHING = Nothing()

if __name__ == "__main__":
    print("Ready", count)
    rc.set_start_update(start, update, None)
    rc.go()
