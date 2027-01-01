"""Modules blocks: their import, the name they use, and the frame that the Modules app exports."""

import json
from pathlib import Path
from typing import Any

import pytest
from modblocks import CASES, convert

IMPORT = "import racecar_modules as modules\n"
MODULES = CASES / "valid" / "modules.blocks.json"
# The Modules app exports these lines around its states.
FRAME = """import racecar_core
import racecar_modules as modules

rc = racecar_core.create_racecar()
state = ""


def start():
    global state
    state = "Follow Line"
    modules.restart()
    rc.drive.set_max_speed(0.25)
    modules.set_safety_stop(0)
    modules.set_map("classroom")


def update():
    global state
    modules.begin(rc, state)

    if state == "Follow Line":
        modules.line_follow(speed=0.6, h_low=95)
        if rc.controller.was_pressed(rc.controller.Button.A):
            state = "Follow Line"
            modules.restart()

    else:
        rc.drive.stop()


if __name__ == "__main__":
    rc.set_start_update(start, update)
    rc.go()
"""


def minimal(*update: dict[str, Any], **changed: Any) -> dict[str, Any]:
    program: dict[str, Any] = json.loads(
        (CASES / "valid" / "minimal.blocks.json").read_text(encoding="utf-8")
    )
    program["program"]["update"] = list(update)
    return {**program, **changed}


def run(content: Any, path: Path) -> "tuple[int, str, str]":
    text = content if isinstance(content, str) else json.dumps(content)
    path.write_text(text, encoding="utf-8")
    result = convert(str(path))
    return result.returncode, result.stdout.decode(), result.stderr.decode()


def test_exported_frame_opens_as_blocks(tmp_path: Path) -> None:
    code, saved, notes = run(FRAME, tmp_path / "frame.py")
    assert (code, notes) == (0, "")
    assert "python" not in json.loads(saved)
    assert "python." not in saved
    _, text, _ = run(json.loads(saved), tmp_path / "frame.blocks.json")
    lines = [line for line in text.splitlines() if line]
    assert lines == [line for line in FRAME.splitlines() if line]


def test_only_modules_programs_import_modules(tmp_path: Path) -> None:
    for path in (CASES / "valid").glob("*.py"):
        assert (IMPORT in path.read_text(encoding="utf-8")) == (path.stem == "modules")
    kept = {"block": "python.code", "inputs": {"code": "modules.other()"}}
    assert IMPORT in run(minimal(kept), tmp_path / "kept.blocks.json")[1]


@pytest.mark.parametrize("top", [None, "from garage import modules"])
def test_other_programs_can_use_the_name(top: Any, tmp_path: Path) -> None:
    get = {"block": "variables.get", "inputs": {"name": "modules"}}
    add = {"block": "lists.append", "inputs": {"list": get, "item": 1}}
    own: dict[str, Any] = (
        {"python": top} if top else {"variables": [{"name": "modules", "value": []}]}
    )
    code, text, notes = run(minimal(add, **own), tmp_path / "own.blocks.json")
    assert code == 0, notes
    assert "modules.append(1)" in text
    assert IMPORT not in text


def test_name_is_taken_in_a_modules_program(tmp_path: Path) -> None:
    program = json.loads(MODULES.read_text(encoding="utf-8"))
    program["variables"].append({"name": "modules", "value": 0})
    code, _, notes = run(program, tmp_path / "taken.blocks.json")
    assert code == 1
    assert "[reserved_name]" in notes
