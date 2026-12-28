import math

WHEEL = 0.05  # radius in meters


def turns(distance):
    return distance / (2 * math.pi * WHEEL)

import racecar_core

rc = racecar_core.create_racecar()

distance = 0
limit = distance * 2
last = None


def start():
    print(turns(1))
    print(last is not None)


def update():
    global distance, last
    distance += rc.physics.get_encoder_speed() * rc.get_delta_time()
    wheel = turns(distance)
    print(round(wheel))
    last = wheel


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
