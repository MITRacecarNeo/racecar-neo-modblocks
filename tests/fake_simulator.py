"""The simulator side of the library's UDP protocol, version 2, for driving programs."""

import socket
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any, Optional

import cv2 as cv
import fake_sensors as sensors
import numpy as np
from fake_car import FRAME, Button
from modblocks import LIBRARY, ROOT

CONNECT, START, UPDATE, EXIT, FINISHED = 1, 2, 3, 4, 5
SEND_NEXT, GET_DELTA_TIME, SET_SPEED_ANGLE, SET_MAX_SPEED = 6, 10, 22, 24
GET_COLOR_IMAGE, GET_DEPTH_IMAGE, GET_LIDAR_SAMPLES = 12, 13, 26
SET_MATRIX, SHOW_TEXT, SET_LEDS = 33, 34, 35
IS_DOWN, WAS_PRESSED, WAS_RELEASED, GET_TRIGGER, GET_JOYSTICK = range(16, 21)
# The simulator sends the color image as red, green, blue, and alpha in 32 packets.
COLOR_IMAGE = cv.cvtColor(sensors.color_image(), cv.COLOR_BGR2RGBA).tobytes()
PACKETS = 32
READINGS = {
    GET_DELTA_TIME: struct.pack("f", FRAME),
    GET_DEPTH_IMAGE: sensors.small_depth_image().tobytes(),
    GET_LIDAR_SAMPLES: sensors.SCAN.tobytes(),
    27: struct.pack("fff", *sensors.ACCELERATION),
    28: struct.pack("fff", *sensors.ANGULAR_VELOCITY),
    29: struct.pack("fff", *sensors.MAGNETIC_FIELD),
    30: struct.pack("f", sensors.SPEED),
    31: struct.pack("f", sensors.VOLTAGE),
    32: struct.pack("f", sensors.CURRENT),
}
VERSION = 2
TIMEOUT = 20


class FakeSimulator:
    """Runs one program; use as a context manager."""

    def __init__(self, program: Path) -> None:
        self.log: list[tuple[float, float]] = []
        self.command: tuple[float, float] = (0, 0)
        self.max_speed = 0.25
        self.matrices: list[Any] = []
        self.texts: list[str] = []
        self.leds: list[list[int]] = []
        self.held: Optional[Button] = None
        self.last_held: Optional[Button] = None
        self.sync, self.connect = (self.bind() for _ in range(2))
        ports = [str(s.getsockname()[1]) for s in (self.sync, self.connect)]
        runner = str(ROOT / "scripts" / "run_program.py")
        self.process = subprocess.Popen(
            [sys.executable, runner, str(LIBRARY), str(program), *ports],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        self.client: tuple[str, int] = ("", 0)

    @staticmethod
    def bind() -> socket.socket:
        result = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        result.bind(("127.0.0.1", 0))
        result.settimeout(TIMEOUT)
        return result

    def __enter__(self) -> "FakeSimulator":
        try:
            data, self.client = self.wait_for_program()
            assert data == bytes([CONNECT, VERSION])
            self.connect.sendto(bytes([CONNECT, 0]), self.client)
            self.call(START)
        except BaseException:
            self.close()
            raise
        return self

    def wait_for_program(self) -> tuple[bytes, tuple[str, int]]:
        self.connect.settimeout(0.25)
        for _ in range(4 * TIMEOUT):
            try:
                data, client = self.connect.recvfrom(8)
                return data, client
            except socket.timeout:
                if self.process.poll() is not None:
                    output, _ = self.process.communicate()
                    raise AssertionError(output.decode()) from None
        raise AssertionError("The program did not connect.")

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self.process.kill()
        self.process.communicate()
        self.sync.close()
        self.connect.close()

    def call(self, header: int) -> None:
        """Run start or update and answer its requests until it finishes."""
        self.sync.sendto(bytes([header]), self.client)
        while True:
            data = self.sync.recv(1024)
            if data[0] == FINISHED:
                return
            if data[0] in READINGS:
                self.sync.sendto(READINGS[data[0]], self.client)
            elif data[0] == GET_COLOR_IMAGE:
                size = len(COLOR_IMAGE) // PACKETS
                for start in range(0, len(COLOR_IMAGE), size):
                    self.sync.sendto(COLOR_IMAGE[start : start + size], self.client)
                    assert self.sync.recv(64) == bytes([SEND_NEXT])
            elif data[0] in (IS_DOWN, WAS_PRESSED, WAS_RELEASED):
                held, last_held = data[1] == self.held, data[1] == self.last_held
                pressed, released = held and not last_held, last_held and not held
                answer = {IS_DOWN: held, WAS_PRESSED: pressed, WAS_RELEASED: released}
                self.sync.sendto(bytes([answer[data[0]]]), self.client)
            elif data[0] == GET_TRIGGER:
                self.sync.sendto(struct.pack("f", sensors.TRIGGERS[data[1]]), self.client)
            elif data[0] == GET_JOYSTICK:
                self.sync.sendto(struct.pack("ff", *sensors.JOYSTICKS[data[1]]), self.client)
            elif data[0] == SET_SPEED_ANGLE:
                _, speed, angle = struct.unpack("Bff", data)
                self.command = (round(speed, 6), round(angle, 6))
            elif data[0] == SET_MAX_SPEED:
                self.max_speed = round(struct.unpack("Bf", data)[1], 6)
            elif data[0] == SET_MATRIX:
                bits = np.unpackbits(np.frombuffer(data[1:], np.uint8))
                self.matrices.append(bits.reshape(8, 24))
            elif data[0] == SHOW_TEXT:
                assert data[1] == len(data) - 2
                self.texts.append(data[2:].decode("ascii"))
            elif data[0] == SET_LEDS:
                assert len(data) == 1 + 3 * sensors.LEDS
                self.leds.append(list(data[1:]))
            else:
                raise AssertionError(f"Unexpected message {data[0]}")

    def frames(self, count: int, press: Optional[Button] = None) -> None:
        self.last_held = None
        for i in range(count):
            self.held = press if i == 0 else None
            self.call(UPDATE)
            self.last_held = self.held
            self.log.append(self.command)

    def exit(self) -> str:
        """Close the program from the simulator's side and return its output."""
        self.sync.sendto(bytes([EXIT]), self.client)
        output, _ = self.process.communicate(timeout=TIMEOUT)
        assert self.process.returncode == 0
        return output.decode()
