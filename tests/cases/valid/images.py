import cv2 as cv

import racecar_core
import racecar_utils as rc_utils

rc = racecar_core.create_racecar()

BLUE = 0


def find_box():
    image = rc.camera.get_color_image()
    if image is not None:
        contour = rc_utils.get_largest_contour(rc_utils.find_contours(rc_utils.crop(image, (0, 240), (480, 640)), BLUE[0], BLUE[1]), 30)
        if contour is not None:
            print(rc_utils.get_contour_center(contour)[0])
            print(rc_utils.get_contour_center(contour)[1])
            print(rc_utils.get_contour_area(contour))
            floor = rc_utils.crop(image, (0, 240), (480, 640))
            rc_utils.draw_contour(floor, contour, rc_utils.ColorBGR.light_blue.value)
            rc_utils.draw_circle(floor, (rc_utils.get_contour_center(contour)[0], rc_utils.get_contour_center(contour)[1]), rc_utils.ColorBGR.red.value, 4)
        print(rc_utils.stack_images_horizontal(image, image))
        print(rc_utils.stack_images_vertical(image, image))
        print(rc_utils.get_largest_contour(rc_utils.find_contours(image, *((40, 50, 50), (80, 255, 255))), 30) is not None)


def find_near():
    depth = rc.camera.get_depth_image()
    print(rc_utils.get_depth_image_center_distance(depth))
    print(rc_utils.get_pixel_average_distance(depth, (0, 639)))
    print(rc_utils.get_closest_pixel(depth)[0])
    print(rc_utils.get_closest_pixel(depth)[1])
    print(rc_utils.colormap_depth_image(depth, 1000))


def find_markers():
    image = rc.camera.get_color_image()
    markers = rc_utils.get_ar_markers(image, marker_type=cv.aruco.DICT_6X6_250)
    for marker in list(markers):
        print(marker.get_id())
        print(marker.get_orientation().name)
        print(marker.get_corners()[2][0])
        print(marker.get_corners()[2][1])
        marker.detect_colors(image, [(*((170, 100, 100), (10, 255, 255)), "red")])
        print(marker.get_color())
    rc_utils.draw_ar_markers(image, markers, rc_utils.ColorBGR.green.value)
    print(len(rc_utils.get_ar_markers(image, marker_type=cv.aruco.DICT_5X5_250)))


def find_objects():
    for object in list(rc.vision.get_detections()):
        print(object.class_id)
        print(object.score)
        print(object.bbox[0])


def find_walls():
    scan = rc.lidar.get_samples()
    print(rc_utils.get_lidar_average_distance(scan, 90))
    print(rc_utils.get_lidar_closest_point(scan, (90, 180))[1])
    print(rc_utils.get_lidar_closest_point(scan, (90, 180))[0])


def start():
    global BLUE
    BLUE = ((90, 50, 50), (120, 255, 255))
    rc_utils.print_colored("ready", rc_utils.TerminalColor.green)
    rc_utils.print_warning("low battery")
    rc_utils.print_error("no image")
    print(rc_utils.format_colored("blue", rc_utils.TerminalColor.blue))


def update():
    find_box()
    find_near()
    find_markers()
    find_objects()
    find_walls()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
