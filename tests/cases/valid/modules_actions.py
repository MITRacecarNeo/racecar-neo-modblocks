import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()

state = ""


def start():
    global state
    state = "Hallway"
    modules.restart()
    rc.drive.set_max_speed(0.25)
    modules.set_safety_stop(0.3)
    modules.record("state")


def update():
    global state
    modules.begin(rc, state)
    if state == "Hallway":
        modules.wall_follow(speed=0.8)
        modules.show_text("Walls")
        modules.led_pattern("chase", "#ff8000", speed=2)
        if modules.distance_driven(1.5):
            state = "Look"
    elif state == "Look":
        modules.stop()
        modules.capture_image("lidar", when="exit")
        if modules.time_passed(2):
            state = "Done"
    elif state == "Done":
        modules.stop()
        modules.stop_recording()
    else:
        modules.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
