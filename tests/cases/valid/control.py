import racecar_core

rc = racecar_core.create_racecar()


def start():
    rc.drive.set_max_speed(0.5)
    rc.set_update_slow_time(0.5)
    print(rc.nav.get_missions())


def update():
    if rc.controller.was_pressed(rc.controller.Button.A):
        rc.nav.go_to(2, 1)
    if rc.controller.was_pressed(rc.controller.Button.B):
        rc.nav.go_to(2, 1, 90)
    if rc.controller.was_pressed(rc.controller.Button.X):
        rc.nav.move(-1)
    if rc.controller.was_pressed(rc.controller.Button.Y):
        rc.nav.run_mission("loop")
    if rc.controller.was_pressed(rc.controller.Button.LB):
        rc.nav.cancel()
        rc.slam.save_map()
        print(rc.slam.get_save_status())
    rc.drive.set_speed_angle(0.5, 0)
    if rc.nav.get_status() == rc.nav.ARRIVED:
        rc.drive.stop()


def update_slow():
    print([rc.nav.get_status(), rc.nav.get_distance_left() or 0])
    if rc.nav.is_active():
        print(rc.nav.get_path())


if __name__ == "__main__":
    rc.set_start_update(start, update, update_slow)
    rc.go()
