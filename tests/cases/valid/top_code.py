import math

WHEEL = 0.05  # radius in meters


def turns(distance):
    return distance / (2 * math.pi * WHEEL)

import racecar_core

rc = racecar_core.create_racecar()

distance = 0


def start():
    print(turns(1))


def update():
    global distance
    distance += rc.physics.get_encoder_speed() * rc.get_delta_time()
    wheel = turns(distance)
    print(round(wheel))


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
