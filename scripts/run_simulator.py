"""Grade a saved Lab D block program in RacecarSim and print the points of each obstacle.

Usage: python scripts/run_simulator.py SIMULATOR_EXE PROGRAM.blocks.json

Starts its own simulator window and stops only that one. Results go to
build/simulator/<time>/: the Python program, logs, and the car's path (path.csv).
"""

import re
import shutil
import socket
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIBRARY = ROOT / ".deps" / "racecar-neo-library" / "library"
OBSTACLES = ["Zigzag", "Spiral", "Hallway", "Maze"]
POINTS = 5
SYNC_PORT, ASYNC_PORT = 5065, 5064
# The four time limits add up to 140 s; the rest is loading.
TIMEOUT = 240


def ports_free() -> bool:
    for port in (SYNC_PORT, ASYNC_PORT):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as test:
            try:
                test.bind(("", port))
            except OSError:
                return False
    return True


def read_summary(log: str) -> list[tuple[float, float]]:
    """Points and seconds of each trial, or an empty list before the run ends."""
    line = next((line for line in log.splitlines() if "Autograder summary:" in line), "")
    trials = re.findall(r"\d+: ([\d.]+) pts, ([\d.]+) s", line)
    return [(float(points), float(seconds)) for points, seconds in trials]


def convert(source: Path, target: Path) -> bool:
    node = shutil.which("node") or "node"
    command = [node, str(ROOT / "build" / "cli.js"), str(source), "-o", str(target)]
    return subprocess.run(command).returncode == 0


def grade(simulator: Path, program: Path, folder: Path) -> list[tuple[float, float]]:
    log = folder / "player.log"
    options = ["-screen-fullscreen", "0", "-screen-width", "960", "-screen-height", "540"]
    options += ["-logFile", str(log), "-racecarsim-level", "lab-d-driving-in-mazes"]
    options += ["-racecarsim-mode", "autograder", "-racecarsim-cars", "1", "-racecarsim-autostart"]
    options += ["-racecarsim-data-dir", str(folder / "data")]
    options += ["-racecarsim-diagnostics", str(folder / "path.csv")]
    runner = [sys.executable, "-u", str(ROOT / "scripts" / "run_program.py")]
    runner += [str(LIBRARY), str(program), str(SYNC_PORT), str(ASYNC_PORT)]
    processes = []
    try:
        processes.append(subprocess.Popen([str(simulator), *options]))
        end = time.monotonic() + TIMEOUT
        # On Windows the library stops if it connects before the simulator listens.
        while ports_free():
            if time.monotonic() > end or processes[0].poll() is not None:
                return []
            time.sleep(0.5)
        with (folder / "program.log").open("wb") as output:
            processes.append(subprocess.Popen(runner, stdout=output, stderr=output))
        while time.monotonic() < end and processes[0].poll() is None:
            # Read after this check, so the summary of a finished run is still found.
            stopped = processes[1].poll() is not None
            text = log.read_text(encoding="utf-8", errors="replace") if log.exists() else ""
            if "Autograder summary:" in text:
                return read_summary(text)
            if stopped:
                print(f"The program stopped. See {folder / 'program.log'}", file=sys.stderr)
                return []
            time.sleep(1)
        return []
    finally:
        for process in processes:
            process.kill()
            process.wait()


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    simulator, source = Path(sys.argv[1]), Path(sys.argv[2])
    if not ports_free():
        print("UDP port 5064 or 5065 is in use. Close the program that uses it.", file=sys.stderr)
        return 1
    folder = ROOT / "build" / "simulator" / datetime.now().strftime("%Y%m%d-%H%M%S")
    (folder / "data").mkdir(parents=True)
    program = folder / "program.py"
    if not convert(source, program):
        return 1
    trials = grade(simulator, program, folder)
    print(f"Results: {folder}")
    for name, (points, seconds) in zip(OBSTACLES, trials):
        mark = "PASS" if points >= POINTS else "FAIL"
        print(f"[{mark}] {name}: {points:g} of {POINTS} points, {seconds:g} s")
    if len(trials) < len(OBSTACLES):
        print(f"Only {len(trials)} of {len(OBSTACLES)} obstacles ran.")
        return 1
    return 0 if all(points >= POINTS for points, _ in trials) else 1


if __name__ == "__main__":
    sys.exit(main())
