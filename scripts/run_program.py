"""Run a generated program on the real library, connected to a simulator on given ports.

Usage: run_program.py LIBRARY PROGRAM SYNC_PORT ASYNC_PORT
"""

import runpy
import sys


def main() -> None:
    library, program, sync_port, async_port = sys.argv[1:]
    sys.path[:0] = [library, f"{library}/simulation"]
    from racecar_core_sim import RacecarSim  # type: ignore[import-not-found]

    # The library's ports are fixed, and a real simulator may be using them.
    RacecarSim._RacecarSim__UNITY_PORT = ("127.0.0.1", int(sync_port))
    RacecarSim._RacecarSim__UNITY_ASYNC_PORT = ("127.0.0.1", int(async_port))
    sys.argv = [program, "-s", "-h"]
    runpy.run_path(program, run_name="__main__")


if __name__ == "__main__":
    main()
