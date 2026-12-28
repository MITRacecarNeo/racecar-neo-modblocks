import racecar_core

rc = racecar_core.create_racecar()

count = 0
speeds = [0.5, -1, True, "fast", []]


def start():
    global count
    # Reset the count
    #
    # and the text
    count = 0
    print("quote \" backslash \\ newline \n {count} café")
    for _ in range(2):
        print(count)


def update():
    global count
    if rc.controller.was_pressed(rc.controller.Button.LB):
        count += 1
        if count > 3:
            count = 0
    else:
        if True:
            # Nothing to do
            pass
        else:
            pass
    ready = count > 2
    if ready:
        print(count)


def update_slow():
    global count
    count = 0
    print(speeds)


if __name__ == "__main__":
    rc.set_start_update(start, update, update_slow)
    rc.go()
