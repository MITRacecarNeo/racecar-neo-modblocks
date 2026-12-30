import racecar_core

rc = racecar_core.create_racecar()

state = "wait"


def start():
    global state
    state = "wait"


def update():
    global state
    if state == "wait":
        rc.drive.stop()
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "left"
    elif state == "left":
        rc.drive.set_speed_angle(0.5, -1)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "right"
        elif True:
            pass
    elif state == "right":
        rc.drive.set_speed_angle(0.5, 1)
    else:
        state = "wait"
    if rc.controller.was_pressed(rc.controller.Button.A):
        rc.drive.stop()
    else:
        # Not a branch
        if True:
            rc.drive.set_speed_angle(0.2, 0)
    if rc.controller.was_pressed(rc.controller.Button.A):
        pass
    elif False:
        pass
    else:
        pass
    if rc.controller.was_pressed(rc.controller.Button.A):
        pass
    else:
        if True:
            pass
        rc.drive.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
