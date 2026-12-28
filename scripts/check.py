"""Build, lint, type-check, and test. CI runs this same script."""

import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATHS = ["scripts", "tests"]


def run(command: list[str]) -> tuple[str, int, str]:
    result = subprocess.run(
        command,
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return " ".join(command[-4:]), result.returncode, result.stdout


def report(results: list[tuple[str, int, str]]) -> bool:
    for name, code, output in results:
        print(f"[{'PASS' if code == 0 else 'FAIL'}] {name}\n{output.rstrip()}", flush=True)
    return all(code == 0 for _, code, _ in results)


def main() -> int:
    npm = shutil.which("npm") or "npm"
    python = [sys.executable, "-m"]
    # The tests need the build and the pinned library.
    if not report([run([npm, "run", "build"]), run([sys.executable, "scripts/fetch_library.py"])]):
        return 1
    checks = [
        [*python, "ruff", "check", *PATHS],
        [*python, "black", "--check", *PATHS],
        [*python, "mypy", *PATHS],
        [*python, "pytest"],
    ]
    with ThreadPoolExecutor() as pool:
        return 0 if report(list(pool.map(run, checks))) else 1


if __name__ == "__main__":
    sys.exit(main())
