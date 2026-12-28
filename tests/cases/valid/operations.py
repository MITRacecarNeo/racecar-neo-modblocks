import racecar_core

rc = racecar_core.create_racecar()

count = 0
numbers = []


def start():
    global numbers
    numbers = [3, 1 + 1, -4]
    numbers.append("end")
    numbers.insert(0, [0, [1.5]])
    numbers[1] = (7 - 2) * 2
    print(numbers)
    print(numbers.pop(-1))
    print(-4 in numbers)
    print(len(numbers))
    for number in list(numbers):
        print(number)


def update():
    global count
    count += 1
    total = count + (2 + 3)
    print((total - (1 - -1)) / 2)
    print(count % 3)
    print(round(total / 4))
    print(round(count / 3, 2))
    print(abs(count - 5))
    print([min(count, 2), max(count, 2)])
    for _ in range(round(total / 2)):
        total -= 1
    print(total)
    if (count == 1 or count >= 3) and not (count != 1):
        print("first frame")
    else:
        print("later frame")
    if rc.slam.get_mode() != "off":
        print("map is on")


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
