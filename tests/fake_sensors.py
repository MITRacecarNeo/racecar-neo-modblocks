"""Sensor readings that the fake car and the fake simulator both give."""

import numpy as np

WIDTH, HEIGHT, MAX_RANGE, SAMPLES = 640, 480, 1200, 1080
# Blue, green, red.
COLOR = (10, 20, 30)
DEPTH = 150.0
SCAN = np.arange(SAMPLES, dtype=np.float32)
ACCELERATION = (0.5, -0.25, 9.75)
ANGULAR_VELOCITY = (0.125, -0.5, 1.5)
MAGNETIC_FIELD = (0.25, -0.125, -0.75)
SPEED, VOLTAGE, CURRENT = 0.625, 7.75, 2.5
# Left, right.
TRIGGERS = (0.25, 0.75)
JOYSTICKS = ((-0.5, 0.25), (1.0, -1.0))
