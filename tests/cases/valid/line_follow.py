import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

LINE = 0
angle = 0


def start():
    global LINE, angle
    rc.drive.stop()
    LINE = ((90, 50, 50), (120, 255, 255))
    angle = 0


def update():
    global angle
    image = rc.camera.get_color_image()
    if image is not None:
        floor = rc_utils.crop(image, (180, 0), (480, 640))
        contour = rc_utils.get_largest_contour(rc_utils.find_contours(floor, LINE[0], LINE[1]), 30)
        if contour is not None:
            angle = rc_utils.remap_range(rc_utils.get_contour_center(contour)[1], 0, 640, -1, 1, True)
    speed = rc_utils.clamp(rc.controller.get_trigger(rc.controller.Trigger.RIGHT) - rc.controller.get_trigger(rc.controller.Trigger.LEFT), -1, 1)
    rc.drive.set_speed_angle(speed, angle)


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
