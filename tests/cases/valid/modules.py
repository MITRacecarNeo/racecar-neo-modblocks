import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()

state = ""


def start():
    global state
    state = "Blue Line"
    modules.restart()
    rc.drive.set_max_speed(0.25)
    modules.set_safety_stop(0.3)
    modules.set_map("classroom")


def update():
    global state
    modules.begin(rc, state)
    if state == "Blue Line":
        modules.line_follow(speed=0.6, h_low=95, h_high=125, s_low=100)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Any Line"
    elif state == "Any Line":
        modules.line_follow()
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Any Line"
            modules.restart()
    else:
        rc.drive.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
