import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()

state = "Look"


def start():
    modules.restart()
    modules.record("state")


def update():
    modules.begin(rc, state)
    modules.stop()
    if modules.marker_seen(marker_type="5x5"):
        modules.show_text("Yes")
    if modules.marker_seen(marker_id=7, size=120, marker_type="6x6"):
        modules.show_text("Yes")
    if modules.object_seen():
        modules.show_text("Yes")
    if modules.object_seen(target_class="car", score_threshold=0.7):
        modules.show_text("Yes")
    if modules.line_seen():
        modules.show_text("Yes")
    if modules.line_seen(h_low=95, s_low=100):
        modules.show_text("Yes")
    if modules.line_lost(1):
        modules.show_text("Yes")
    if modules.line_lost(2, h_low=95, min_area=50):
        modules.show_text("Yes")
    if modules.marker_lost(1):
        modules.show_text("Yes")
    if modules.marker_lost(1, marker_id=7, marker_type="5x5"):
        modules.show_text("Yes")
    if modules.object_lost(1):
        modules.show_text("Yes")
    if modules.object_lost(1, target_class="car"):
        modules.show_text("Yes")
    if modules.safety_stopped(0.8):
        modules.show_text("Yes")
    if modules.path_clear(1, 1):
        modules.show_text("Yes")
    if modules.time_passed(3):
        modules.show_text("Yes")
    if modules.distance_driven(1):
        modules.show_text("Yes")
    if modules.turned(90):
        modules.show_text("Yes")
    if modules.turned(45, "left"):
        modules.show_text("Yes")
    if modules.button_pressed("A"):
        modules.show_text("Yes")
    if modules.car_stuck(1):
        modules.show_text("Yes")
    if modules.steps_finished():
        modules.show_text("Yes")
    if modules.waypoints_finished():
        modules.show_text("Yes")
    if modules.waypoint_unreachable():
        modules.show_text("Yes")
    if modules.at_waypoint(0, 0):
        modules.show_text("Yes")
    if modules.at_waypoint(1, 2.5, radius=1, heading=90, tolerance=20):
        modules.show_text("Yes")
    if modules.localization_lost(3):
        modules.show_text("Yes")
    if modules.localization_found():
        modules.show_text("Yes")
    modules.led_pattern("solid")
    modules.led_pattern("rainbow")
    modules.led_pattern("blink", "#ff0000", speed=2)
    modules.capture_image("color")
    modules.capture_image("depth", when="exit", dataset="hall")
    modules.stop_recording()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
