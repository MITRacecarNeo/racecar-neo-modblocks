import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()

state = ""


def start():
    global state
    state = "Walls"
    modules.restart()


def update():
    global state
    modules.begin(rc, state)
    if state == "Walls":
        modules.wall_follow(speed=0.8)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Same Distance"
    elif state == "Same Distance":
        modules.wall_follow(mode="static", kp=0.7, side_weight=-0.1)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Marker"
    elif state == "Marker":
        modules.marker_follow(marker_type="5x5")
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Marker 3"
    elif state == "Marker 3":
        modules.marker_follow(speed=0.5, marker_type="6x6", marker_id=3, stop_size=120)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Object"
    elif state == "Object":
        modules.car_follow()
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Car"
    elif state == "Car":
        modules.car_follow(target_class="car", score_threshold=0.6)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Steps"
    elif state == "Steps":
        modules.instruction_follow([[2, 0.5, 0], [1, 0.5, -1]], speed=0.5)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Drive"
    elif state == "Drive":
        modules.manual_drive(forward="right_trigger", backward="left_trigger", left="left_stick_left")
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Walls"
    else:
        modules.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
