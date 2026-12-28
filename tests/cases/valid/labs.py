import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

FLOOR = ((240, 0), (rc.camera.get_height(), rc.camera.get_width()))
BLUE = ((90, 50, 50), (120, 255, 255))
offset = 0.5


def draw_line():
    dots = ["-"] * 32
    dots[int(offset * 10)] = "|"
    print("".join(dots) + " : offset = " + str(offset))
    print("=" * 40)


def start():
    draw_line()
    print(f"Offset {offset}, {{twice}}: {offset * 2}")
    print("Squared:", offset ** 2, "Negative:", -offset)


def update():
    image = rc.camera.get_color_image()
    if image is None:
        print("No image")
    else:
        floor = rc_utils.crop(image, FLOOR[0], FLOOR[1])
        contours = rc_utils.find_contours(floor, BLUE[0], BLUE[1])
        contour = rc_utils.get_largest_contour(contours, 30)
        if contour is not None:
            center = rc_utils.get_contour_center(contour)
            rc_utils.draw_contour(floor, contour, rc_utils.ColorBGR.green.value)
            rc_utils.draw_circle(floor, center, rc_utils.ColorBGR.red.value, 6)
            print("Center:", center, "Row:", center[0])
    scan = rc.lidar.get_samples()
    closest = rc_utils.get_lidar_closest_point(scan, (315, 45))
    ahead = rc_utils.get_lidar_average_distance(scan, 0, 10)
    print("Closest:", closest[1], "Ahead:", ahead)
    (x, y) = rc.controller.get_joystick(rc.controller.Joystick.LEFT)
    rc.drive.set_speed_angle(y, x)


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
