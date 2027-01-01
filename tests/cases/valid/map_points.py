import racecar_core

rc = racecar_core.create_racecar()

points = [[1, 2], [3, 4, 90]]


def start():
    pass


def update():
    if rc.controller.was_pressed(rc.controller.Button.A):
        rc.nav.follow([[2, 1], [4, 1, 90], [4, 3, None, 0.5], [0, -1, 180, 1]], speed=0.6)
    if rc.controller.was_pressed(rc.controller.Button.B):
        rc.nav.follow(points)
    print(rc.nav.get_waypoint())


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
