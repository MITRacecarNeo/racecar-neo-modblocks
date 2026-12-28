import cv2 as cv

import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

frames = 0


def show_screen():
    image = rc.camera.get_color_image()
    if image is not None:
        rc.display.show_color_image(image)
    depth = rc.camera.get_depth_image()
    if depth is not None:
        rc.display.show_depth_image(depth, 500)
    rc.display.show_lidar(rc.lidar.get_samples(), max_range=800)


def show_matrix():
    dots = rc.display.new_matrix()
    dots[0, 23] = 1
    rc.display.set_matrix(dots)
    dots[7, 0] = 1
    dots[0, 23] = 0
    rc.display.set_matrix(dots)
    print(rc.display.get_matrix())
    image = rc.camera.get_color_image()
    if image is not None:
        rc.display.set_matrix(rc_utils.pixelate_image(cv.cvtColor(image, cv.COLOR_BGR2GRAY)) > 40)
    rc.display.show_text(str(frames))


def show_leds():
    rc.led.set_color((0, 0, 255))
    rc.led.set_pixel(rc.led.get_num_pixels() - 1, (1, 2, 3))
    rc.led.set_pixels([(255, 0, 0), (0, 0, 0), rc.led.get_pixels()[83]])


def start():
    rc.telemetry.declare_variables("speed", "frame")
    rc.led.clear()
    rc.display.show_text(str("Ready"))


def update():
    global frames
    frames += 1
    rc.telemetry.record(rc.physics.get_encoder_speed(), frames)
    if rc.controller.was_pressed(rc.controller.Button.A):
        show_screen()
    if rc.controller.was_pressed(rc.controller.Button.B):
        show_matrix()
    if rc.controller.was_pressed(rc.controller.Button.X):
        show_leds()
    if rc.controller.was_pressed(rc.controller.Button.Y):
        rc.telemetry.visualize()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
