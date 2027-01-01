import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()

state = ""


def start():
    global state
    state = "Follow Walls"
    modules.restart()
    rc.drive.set_max_speed(0.25)
    modules.set_safety_stop(0)


def update():
    global state
    modules.begin(rc, state)
    if state == "Follow Walls":
        modules.wall_follow()
        if modules.distance_driven(1.5):
            state = "Wait"
    elif state == "Wait":
        modules.stop()
        if modules.time_passed(3):
            state = "Follow Walls"
    else:
        modules.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
