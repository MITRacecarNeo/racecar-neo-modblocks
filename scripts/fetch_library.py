"""Clone the pinned racecar-neo-library into .deps/ and check its commit."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / ".deps" / "racecar-neo-library"


def head() -> str:
    result = subprocess.run(
        ["git", "-C", str(TARGET), "rev-parse", "HEAD"], capture_output=True, text=True, check=True
    )
    return result.stdout.strip()


def main() -> int:
    pin = json.loads((ROOT / "config" / "pins.json").read_text(encoding="utf-8"))["library"]
    if not (TARGET / ".git").exists():
        TARGET.parent.mkdir(exist_ok=True)
        clone = ["git", "-c", "advice.detachedHead=false", "clone", "--quiet", "--depth", "1"]
        subprocess.run([*clone, "--branch", pin["tag"], pin["repository"], str(TARGET)], check=True)
    if not head().startswith(pin["commit"]):
        print(
            f"{TARGET} is at {head()[:7]}, not {pin['commit']} ({pin['tag']}). "
            "Delete this folder and run the script again.",
            file=sys.stderr,
        )
        return 1
    print(f"racecar-neo-library {pin['tag']} ({pin['commit']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
