"""The simulator side of the library's UDP protocol, version 2, for driving programs."""

import socket
import struct
import subprocess
import sys
from pathlib import Path
from typing import Optional

from fake_car import FRAME, Button
from modblocks import LIBRARY, ROOT

CONNECT, START, UPDATE, EXIT, FINISHED = 1, 2, 3, 4, 5
GET_DELTA_TIME, WAS_PRESSED, SET_SPEED_ANGLE = 10, 17, 22
VERSION = 2
TIMEOUT = 20


class FakeSimulator:
    """Runs one program; use as a context manager."""

    def __init__(self, program: Path) -> None:
        self.log: list[tuple[float, float]] = []
        self.command: tuple[float, float] = (0, 0)
        self.pressed: Optional[Button] = None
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
            data = self.sync.recv(64)
            if data[0] == FINISHED:
                return
            if data[0] == GET_DELTA_TIME:
                self.sync.sendto(struct.pack("f", FRAME), self.client)
            elif data[0] == WAS_PRESSED:
                self.sync.sendto(bytes([data[1] == self.pressed]), self.client)
            elif data[0] == SET_SPEED_ANGLE:
                _, speed, angle = struct.unpack("Bff", data)
                self.command = (round(speed, 6), round(angle, 6))
            else:
                raise AssertionError(f"Unexpected message {data[0]}")

    def frames(self, count: int, press: Optional[Button] = None) -> None:
        for i in range(count):
            self.pressed = press if i == 0 else None
            self.call(UPDATE)
            self.log.append(self.command)

    def exit(self) -> str:
        """Close the program from the simulator's side and return its output."""
        self.sync.sendto(bytes([EXIT]), self.client)
        output, _ = self.process.communicate(timeout=TIMEOUT)
        assert self.process.returncode == 0
        return output.decode()
