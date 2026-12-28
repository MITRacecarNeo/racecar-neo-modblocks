"""Paths and the converter command, shared by the tests."""

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CASES = ROOT / "tests" / "cases"
DEFINITIONS = ROOT / "src" / "definitions"
LIBRARY = ROOT / ".deps" / "racecar-neo-library" / "library"


def convert(*args: str) -> "subprocess.CompletedProcess[bytes]":
    node = shutil.which("node")
    assert node, "Node.js is not installed"
    return subprocess.run([node, str(ROOT / "build" / "cli.js"), *args], capture_output=True)


def load_blocks() -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    for path in sorted(DEFINITIONS.glob("*.json")):
        if path.name not in ("categories.json", "helpers.json", "no_blocks.json"):
            blocks += json.loads(path.read_text(encoding="utf-8"))
    return blocks


def load_helpers() -> list[dict[str, Any]]:
    helpers: list[dict[str, Any]] = json.loads(
        (DEFINITIONS / "helpers.json").read_text(encoding="utf-8")
    )
    return helpers
