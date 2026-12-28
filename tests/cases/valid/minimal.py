import racecar_core

rc = racecar_core.create_racecar()


def start():
    pass


def update():
    pass


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
