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
    TURN_TIME = 1.47
    add_step(4.12, 0.5, 0)
    add_step(TURN_TIME, 0.5, 1)
    add_step(2.17, 0.5, 0)
    add_step(TURN_TIME, 0.5, -1)
    add_step(3, 0.5, 0)


def drive_spiral():
    queue.clear()
    SPEED = 0.64
    add_step(4.78, SPEED, 0)
    add_step(1.15, SPEED, 1)
    add_step(6.07, SPEED, 0)
    add_step(1.15, SPEED, 1)
    add_step(4.72, SPEED, 0)
    add_step(1.17, SPEED, 1)
    add_step(3.25, SPEED, 0)
    add_step(1.13, SPEED, 1)
    add_step(2.25, SPEED, 0)


def drive_hallway():
    queue.clear()
    add_step(1.8, 0.5, 0.14)
    add_step(1.8, 0.5, -0.14)
    add_step(1.35, 0.5, -0.41)
    add_step(1.35, 0.5, 0.41)
    add_step(1.35, 0.5, 0.47)
    add_step(1.35, 0.5, -0.47)
    add_step(1.23, 0.5, -0.48)
    add_step(1.23, 0.5, 0.48)
    add_step(1.22, 0.5, 0.58)
    add_step(1.22, 0.5, -0.58)
    add_step(1.13, 0.5, -0.35)
    add_step(1.13, 0.5, 0.35)
    add_step(1.6, 0.5, 0)


def drive_maze():
    queue.clear()
    SPEED = 0.46
    add_step(11.1, SPEED, 0)
    add_step(1.57, SPEED, -1)
    add_step(6.48, SPEED, 0)
    add_step(1.57, SPEED, -1)
    add_step(0.05, SPEED, 0)
    add_step(1.55, SPEED, -1)
    add_step(4.23, SPEED, 0)
    add_step(3.13, SPEED, 1)
    add_step(2.03, SPEED, 0)
    add_step(1.57, SPEED, -1)
    add_step(2.57, SPEED, 0)
    add_step(1.57, SPEED, 1)
    add_step(0.23, SPEED, 0)
    add_step(1.57, SPEED, 1)
    add_step(2.57, SPEED, 0)
    add_step(1.58, SPEED, -1)
    add_step(0.3, SPEED, 0)
    add_step(1.57, SPEED, -1)
    add_step(7.85, SPEED, 0)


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
