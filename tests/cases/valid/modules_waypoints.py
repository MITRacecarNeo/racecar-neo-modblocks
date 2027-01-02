import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()

state = ""


def start():
    global state
    state = "Tour"
    modules.restart()
    rc.drive.set_max_speed(0.25)
    modules.set_safety_stop(0)
    modules.set_map("classroom")


def update():
    global state
    modules.begin(rc, state)
    if state == "Tour":
        modules.waypoint_follow([[1, 2], [3, 4, 90], [5, 6, None, 0.5]], speed=0.6)
        if modules.waypoints_finished():
            state = "Done"
        elif modules.waypoint_unreachable():
            state = "Done"
    elif state == "Done":
        modules.stop()
    else:
        modules.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
