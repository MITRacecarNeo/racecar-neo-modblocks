"""
Title: Drive in a square
Purpose: Written by hand, in the layout of the lab files
"""

########################################################################################
# Imports
########################################################################################

import math
import sys

sys.path.insert(0, "../library")
import racecar_core

########################################################################################
# Global variables
########################################################################################

rc = racecar_core.create_racecar()

# >> Constants
SIDE_TIME = 0.05  # Seconds for one side
TURN = ((1.0), 0.5)
MESSAGES = ['start', "it's a \"square\""]

# >> Variables
steps = []
speed, angle = 0.0, 0.0
last = None  # The last button


class Counter:
    """Counts sides."""

    def __init__(self):
        self.sides = 0


sides = Counter()

########################################################################################
# Functions
########################################################################################

# [FUNCTION] Adds one step.
# Used by drive_square
def add(time, new_speed, new_angle=0):
    steps.append([time, new_speed, new_angle])


def start() -> None:
    """
    Runs once.
    """
    global speed
    global angle

    speed = 0; angle = 0
    steps.clear()
    rc.drive.set_speed_angle( speed,angle )
    print(
        "Controls:\n"
        "   A = square"
    )


# [FUNCTION] Runs every frame
def update():
    global speed, angle
    global last

    if rc.controller.was_pressed(rc.controller.Button.A): drive_square()
    elif (rc.controller.was_pressed(rc.controller.Button.B)):  # Stop
        steps.clear()
        last = 'B'
    # Neither button
    else:
        pass

    if last is not None and not last == 'A' or len(steps) > 40:
        print('last', last)
        last = None

    if len(steps) > 0:
        speed = steps[0][1]
        angle = steps[0][2]
        steps[0][0] = steps[0][0] - rc.get_delta_time()
        if steps[0][0] <= 0:
            del steps[0]  # Next step
    else:
        speed = angle = 0

    rc.drive.set_speed_angle(speed, max(-1, min(angle, 1)))


# [FUNCTION] Adds four sides and four turns
def drive_square():
    global last
    steps.clear()
    for side in range(4):
        add(SIDE_TIME, .5)
        add(TURN[0] * SIDE_TIME / 2, TURN[1], math.cos(0))
        sides.sides += 1
    last = "A"
    print(sides.sides, "sides")

    # The end


def update_slow():
    for message in MESSAGES:
        # One line each
        print(message)


########################################################################################
# DO NOT MODIFY
########################################################################################

if __name__ == '__main__':
    rc.set_start_update(start, update, update_slow)
    rc.go()
