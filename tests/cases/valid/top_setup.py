import math

import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

rc.drive.set_max_speed(0.5)
FASTEST = rc_utils.clamp(math.pi, 0, 1)
print("Fastest:", FASTEST)


def start():
    message = """Line one
line two
        line three"""
    print(message)


def update():
    rc.drive.set_speed_angle(FASTEST, 0)


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
