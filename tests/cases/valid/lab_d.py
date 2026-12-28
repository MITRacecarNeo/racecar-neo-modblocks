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


def drive_zigzag():
    queue.clear()
    TURN_TIME = 1.2
    add_step(3.5, 0.5, 0)
    add_step(TURN_TIME, 0.5, 1)
    add_step(1.8, 0.5, 0)
    add_step(TURN_TIME, 0.5, -1)
    add_step(2.5, 0.5, 0)


def drive_spiral():
    queue.clear()
    SPEED = 0.6
    add_step(4, SPEED, 0)
    add_step(1, SPEED, 1)
    add_step(5.5, SPEED, 0)
    add_step(1, SPEED, 1)
    add_step(4.2, SPEED, 0)
    add_step(1.3, SPEED, 1)
    add_step(3, SPEED, 0)
    add_step(1.2, SPEED, 1)
    add_step(2, SPEED, 0)


def drive_hallway():
    queue.clear()
    add_step(1.5, 0.5, 0.1)
    add_step(1.5, 0.5, -0.1)
    add_step(1.2, 0.5, -0.3)
    add_step(1.2, 0.5, 0.3)
    add_step(1.2, 0.5, 0.4)
    add_step(1.2, 0.5, -0.4)
    add_step(1, 0.5, -0.5)
    add_step(1, 0.5, 0.5)
    add_step(1, 0.5, 0.6)
    add_step(1, 0.5, -0.6)
    add_step(0.9, 0.5, -0.2)
    add_step(0.9, 0.5, 0.2)
    add_step(1.5, 0.5, 0)


def drive_maze():
    queue.clear()
    SPEED = 0.5
    add_step(9, SPEED, 0)
    add_step(1.3, SPEED, -1)
    add_step(5.5, SPEED, 0)
    add_step(1.3, SPEED, -1)
    add_step(0.2, SPEED, 0)
    add_step(1.4, SPEED, -1)
    add_step(3.5, SPEED, 0)
    add_step(2.6, SPEED, 1)
    add_step(1.5, SPEED, 0)
    add_step(1.3, SPEED, -1)
    add_step(2, SPEED, 0)
    add_step(1.3, SPEED, 1)
    add_step(0.4, SPEED, 0)
    add_step(1.3, SPEED, 1)
    add_step(2, SPEED, 0)
    add_step(1.4, SPEED, -1)
    add_step(0.5, SPEED, 0)
    add_step(1.3, SPEED, -1)
    add_step(6, SPEED, 0)


def start():
    rc.drive.stop()
    queue.clear()
    print("Lab D: A zigzag, B spiral, X hallway, Y maze")


def update():
    if rc.controller.was_pressed(rc.controller.Button.A):
        drive_zigzag()
    if rc.controller.was_pressed(rc.controller.Button.B):
        drive_spiral()
    if rc.controller.was_pressed(rc.controller.Button.X):
        drive_hallway()
    if rc.controller.was_pressed(rc.controller.Button.Y):
        drive_maze()
    follow_steps()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
