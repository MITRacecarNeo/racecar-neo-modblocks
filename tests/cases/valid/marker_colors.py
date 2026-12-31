import cv2 as cv

import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

BLUE = ((90, 100, 100), (120, 255, 255), "blue")
RED = ((170, 100, 100), (10, 255, 255), "red")


def start():
    rc.drive.stop()


def update():
    image = rc.camera.get_color_image()
    if image is not None:
        markers = rc_utils.detect_colors(image, [BLUE, RED])
        for marker in list(markers):
            print(marker.get_color())
        markers = rc_utils.detect_colors(image, [BLUE, ((170, 100, 100), (20, 255, 255), "orange")], rc_utils.get_ar_markers(image, marker_type=cv.aruco.DICT_6X6_250))
        for marker in list(markers):
            print(marker.get_color())


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
