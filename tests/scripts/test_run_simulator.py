"""Parts of the simulator run that need no simulator."""

import socket

from run_simulator import SYNC_PORT, ports_free, read_summary


def test_summary() -> None:
    log = (
        "Loading\nAutograder summary: Labs-Lab D: Driving in Mazes, score 15, error False, "
        "trials [1: 5 pts, 7.25 s; 2: 5 pts, 9 s; 3: 0 pts, 30 s; 4: 5 pts, 41.5 s], score code X\n"
    )
    assert read_summary(log) == [(5, 7.25), (5, 9), (0, 30), (5, 41.5)]
    assert read_summary("Loading\n") == []


def test_port_in_use_is_noticed() -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as other:
        try:
            other.bind(("", SYNC_PORT))
        except OSError:
            pass  # A simulator already holds the port.
        assert not ports_free()
