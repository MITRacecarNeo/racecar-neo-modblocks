import racecar_core

rc = racecar_core.create_racecar()


def map_position(part):
    pose = rc.slam.get_pose()
    if pose is None:
        return 0
    return pose[part]


def map_is(x, y, state):
    grid = rc.slam.get_map()
    if grid is None:
        return state == -1
    return grid.value_at(x, y) == state


def print_camera():
    print(rc.camera.get_color_image())
    print(rc.camera.get_depth_image())
    print(rc.vision.get_detections())
    print(rc.lidar.get_samples())


def print_motion():
    print(rc.physics.get_encoder_speed())
    print(rc.physics.get_linear_acceleration()[0])
    print(rc.physics.get_linear_acceleration()[1])
    print(rc.physics.get_linear_acceleration()[2])
    print(rc.physics.get_angular_velocity()[2])
    print(rc.physics.get_angular_velocity()[1])
    print(rc.physics.get_angular_velocity()[0])
    print(rc.physics.get_magnetic_field()[0])
    print(rc.physics.get_magnetic_field()[1])
    print(rc.physics.get_magnetic_field()[2])
    print(rc.physics.get_battery_voltage())
    print(rc.physics.get_battery_current())
    print(rc.get_delta_time())
    print(rc.physics.get_rc_channels()[0])
    print(rc.physics.get_rc_channels()[1])
    print(rc.physics.get_rc_channels()[2])
    print(rc.physics.get_rc_channels()[3])
    print(rc.physics.get_rc_channels()[4])
    print(rc.physics.get_rc_channels()[5])
    print(rc.physics.get_rc_channels()[6])
    print(rc.physics.get_rc_channels()[7])


def print_map():
    print(rc.slam.get_mode())
    print(rc.slam.get_map_name())
    print(rc.slam.get_save_status())
    if rc.slam.is_localized():
        print(map_position(0))
        print(map_position(1))
        print(map_position(2))
    print(map_is(map_position(0), map_position(1), 0))
    print(map_is(1, 0.5, 100))
    print(map_is(-50, 0, -1))


def print_gamepad():
    print(rc.controller.get_trigger(rc.controller.Trigger.LEFT))
    print(rc.controller.get_trigger(rc.controller.Trigger.RIGHT))
    print(rc.controller.get_joystick(rc.controller.Joystick.LEFT)[0])
    print(rc.controller.get_joystick(rc.controller.Joystick.LEFT)[1])
    print(rc.controller.get_joystick(rc.controller.Joystick.RIGHT)[0])
    print(rc.controller.get_joystick(rc.controller.Joystick.RIGHT)[1])


def start():
    rc.drive.stop()
    print(rc.camera.get_width())
    print(rc.camera.get_height())
    print(rc.camera.get_max_range())
    print(rc.lidar.get_num_samples())


def update():
    if rc.controller.was_pressed(rc.controller.Button.A):
        print_camera()
    if rc.controller.was_pressed(rc.controller.Button.B):
        print_motion()
    if rc.controller.was_pressed(rc.controller.Button.X):
        print_map()
    if rc.controller.is_down(rc.controller.Button.Y):
        print_gamepad()
    if rc.controller.was_released(rc.controller.Button.Y):
        print("Y released")


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
