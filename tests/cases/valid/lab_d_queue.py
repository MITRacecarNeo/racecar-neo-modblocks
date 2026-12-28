import racecar_core

rc = racecar_core.create_racecar()

queue = []


def drive_zigzag():
    queue.clear()
    STRAIGHT_TIME = 4.12
    TURN_TIME = 1.47
    queue.append([STRAIGHT_TIME, 0.5, 0])
    queue.append([TURN_TIME, 0.5, 1])
    queue.append([2.17, 0.5, 0])
    queue.append([TURN_TIME, 0.5, -1])
    queue.append([3, 0.5, 0])


def start():
    rc.drive.stop()
    queue.clear()
    print("Lab D: A zigzag")


def update():
    if rc.controller.was_pressed(rc.controller.Button.A):
        drive_zigzag()
    speed = 0
    angle = 0
    # Follow the first step until its time is used up
    if len(queue) > 0:
        speed = queue[0][1]
        angle = queue[0][2]
        queue[0][0] -= rc.get_delta_time()
        if queue[0][0] <= 0:
            queue.pop(0)
    rc.drive.set_speed_angle(speed, angle)


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
