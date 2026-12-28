import racecar_core

rc = racecar_core.create_racecar()

# Drive steps to run, each [time remaining, speed, angle]
queue = []


def add_step(time, speed, angle):
    queue.append([time, speed, angle])


def follow_steps():
    speed = 0
    angle = 0
    if len(queue) > 0:
        speed = queue[0][1]
        angle = queue[0][2]
        queue[0][0] -= rc.get_delta_time()
        if queue[0][0] <= 0:
            queue.pop(0)
    rc.drive.set_speed_angle(speed, angle)


def start():
    pass


def update():
    if _____:
        add_step(1, _____, _____)
    follow_steps()
    _____()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
