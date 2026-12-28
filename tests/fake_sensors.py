"""Sensor readings that the fake car and the fake simulator both give."""

from typing import Any

import cv2 as cv
import numpy as np

WIDTH, HEIGHT, MAX_RANGE, SAMPLES = 640, 480, 1200, 1080
# Blue, green, red.
COLOR = (10, 20, 30)
DEPTH, NEAR_DEPTH = 150.0, 50.0
SCAN = np.arange(SAMPLES, dtype=np.float32)
ACCELERATION = (0.5, -0.25, 9.75)
ANGULAR_VELOCITY = (0.125, -0.5, 1.5)
MAGNETIC_FIELD = (0.25, -0.125, -0.75)
SPEED, VOLTAGE, CURRENT = 0.625, 7.75, 2.5
LEDS = 84
# Left, right.
TRIGGERS = (0.25, 0.75)
JOYSTICKS = ((-0.5, 0.25), (1.0, -1.0))


def color_image() -> Any:
    """A blue box, and AR marker 7 with a white margin and a red border."""
    image = np.full((HEIGHT, WIDTH, 3), COLOR, np.uint8)
    image[200:260, 300:360] = (255, 0, 0)
    image[70:230, 70:230] = (0, 0, 255)
    image[85:215, 85:215] = (255, 255, 255)
    markers = cv.aruco.getPredefinedDictionary(cv.aruco.DICT_6X6_250)
    image[100:200, 100:200] = cv.aruco.generateImageMarker(markers, 7, 100)[:, :, np.newaxis]
    return image


def small_depth_image() -> Any:
    """The depth image as the simulator sends it: an eighth of the width and height."""
    image = np.full((HEIGHT // 8, WIDTH // 8), DEPTH, np.float32)
    image[20:30, 50:60] = NEAR_DEPTH
    return image


def depth_image() -> Any:
    return cv.resize(small_depth_image(), (WIDTH, HEIGHT), interpolation=cv.INTER_AREA)
