"""Modules blocks: their import, the name they use, and the frame that the Modules app exports."""

import ast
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
        assert (IMPORT in path.read_text(encoding="utf-8")) == path.stem.startswith("modules")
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


BEGIN = {"block": "modules.begin", "inputs": {"state": "state"}}
STOP = {"block": "modules.stop"}
STATE = {"variables": [{"name": "state", "value": ""}]}
FIRST = 'Put "begin Modules pass" first in "on update". [missing_block]'


@pytest.mark.parametrize(
    ("start", "update", "message"),
    [
        ([], [BEGIN, STOP, STOP], ""),
        ([], [STOP, STOP], f"program.update[0]: {FIRST}"),
        ([], [STOP, BEGIN], f"program.update[0]: {FIRST}"),
        ([STOP], [BEGIN], 'program.start[0]: Move this block to "on update". [wrong_stack]'),
        ([], [{"block": "python.code", "inputs": {"code": "modules.begin(rc, state)"}}, STOP], ""),
    ],
)
def test_begin_comes_first(start: Any, update: Any, message: str, tmp_path: Path) -> None:
    program = minimal(*update, **STATE)
    program["program"]["start"] = start
    code, _, notes = run(program, tmp_path / "order.blocks.json")
    assert code == bool(message)
    assert notes.strip().endswith(message)
    assert notes.count("[") == (2 if message else 0)


@pytest.mark.parametrize("in_function", [[BEGIN, STOP], [STOP]])
def test_begin_and_functions(in_function: Any, tmp_path: Path) -> None:
    go = {"block": "functions.run", "inputs": {"name": "go"}}
    program = minimal(go, **STATE)
    program["program"]["functions"] = [{"name": "go", "body": in_function}]
    _, _, notes = run(program, tmp_path / "function.blocks.json")
    assert (FIRST in notes) == (BEGIN not in in_function)


def test_long_calls_of_the_app_become_blocks(tmp_path: Path) -> None:
    """The app breaks long calls into lines. The blocks write the same call on one line."""
    call = """modules.instruction_follow(
            [
                [2, 0.5, 0],
                [1, 0.5, -1],
            ],
            speed=0.5,
        )"""
    line = "modules.line_follow(speed=0.6, h_low=95)"
    text = FRAME.replace(line, call)
    _, saved, notes = run(text, tmp_path / "long.py")
    assert notes == ""
    assert "python." not in saved
    _, again, _ = run(json.loads(saved), tmp_path / "long.blocks.json")
    assert ast.dump(ast.parse(again)) == ast.dump(ast.parse(text))


@pytest.mark.parametrize(
    ("line", "written"),
    [
        ("modules.time_passed()", "modules.time_passed(3)"),
        ("modules.time_passed(seconds=2)", "modules.time_passed(2)"),
        ("modules.path_clear(seconds=2)", "modules.path_clear(1, 2)"),
        ("modules.path_clear(seconds=2, distance=3)", "modules.path_clear(3, 2)"),
        ('modules.turned(90, "either")', "modules.turned(90)"),
        ('modules.turned(45, direction="left")', 'modules.turned(45, "left")'),
        ("modules.line_lost(2, h_low=None)", "modules.line_lost(2)"),
        ('modules.led_pattern("solid", "#00a0ff")', 'modules.led_pattern("solid")'),
        ('modules.led_pattern("blink", speed=2)', 'modules.led_pattern("blink", speed=2)'),
    ],
)
def test_other_ways_to_give_an_argument(line: str, written: str, tmp_path: Path) -> None:
    # A check is a value, and an action is a statement.
    place = "{}" if "led_pattern" in line else "print({})"
    text = FRAME.replace("modules.line_follow(speed=0.6, h_low=95)", place.format(line))
    _, saved, notes = run(text, tmp_path / "other.py")
    assert notes == ""
    _, again, _ = run(json.loads(saved), tmp_path / "other.blocks.json")
    assert f"        {place.format(written)}\n" in again


@pytest.mark.parametrize(
    "line",
    [
        "modules.time_passed(1, 2)",
        "modules.time_passed(1, seconds=2)",
        "modules.time_passed(*values)",
        'modules.turned(90, "up")',
        'modules.marker_seen("7")',
        'modules.led_pattern("solid", "red")',
    ],
)
def test_other_arguments_stay_code(line: str, tmp_path: Path) -> None:
    text = FRAME.replace("modules.line_follow(speed=0.6, h_low=95)", f"print({line})")
    _, saved, _ = run(text, tmp_path / "other.py")
    assert "python." in saved
    _, again, _ = run(json.loads(saved), tmp_path / "other.blocks.json")
    assert line in again


def test_led_color_is_checked(tmp_path: Path) -> None:
    led = {
        "block": "modules.led_pattern",
        "inputs": {"pattern": "blink", "color": "red", "speed": 1},
    }
    _, _, notes = run(minimal(BEGIN, led, **STATE), tmp_path / "led.blocks.json")
    assert "Enter a color such as #00a0ff. [bad_value]" in notes


def test_check_cannot_be_a_starting_value(tmp_path: Path) -> None:
    check = {"block": "modules.localization_found"}
    variables = [*STATE["variables"], {"name": "ready", "value": check}]
    _, _, notes = run(minimal(BEGIN, variables=variables), tmp_path / "value.blocks.json")
    assert "A starting value cannot use this block." in notes


LINE_CALL = "modules.line_follow(speed=0.6, h_low=95)"


@pytest.mark.parametrize(
    ("points", "code"),
    [
        ("[[1, 2]]", False),
        ("[[-1, 2.5, -90], [1, 2, None, 3]]", False),
        ("[[x, 2], [1, y, 90, 0.5]]", False),
        ("[]", False),
        ("x", False),
        # The point block writes these in another way.
        ("[[1, 2, None]]", True),
        ("[[1, 2, 90, 0.25]]", True),
        ("[[1, 2, 90, 5]]", True),
        ("[[1]]", True),
        ("[(1, 2)]", True),
    ],
)
def test_points(points: str, code: bool, tmp_path: Path) -> None:
    call = f"modules.waypoint_follow({points}, speed=0.6)"
    text = FRAME.replace(LINE_CALL, call).replace('state = ""', 'state = ""\nx = 1\ny = 2')
    status, saved, _ = run(text, tmp_path / "points.py")
    assert status == 0
    assert ("python." in saved) == code
    _, again, _ = run(json.loads(saved), tmp_path / "points.blocks.json")
    assert f"        {call}\n" in again


def test_same_list_in_other_places_stays_a_list(tmp_path: Path) -> None:
    text = FRAME.replace(LINE_CALL, "print([[1, 2], [3, 4, 90]])")
    assert "nav.point" not in run(text, tmp_path / "list.py")[1]


def test_waypoints_need_points(tmp_path: Path) -> None:
    follow = {"block": "modules.waypoint_follow", "inputs": {"points": [[1, 2]], "speed": 1}}
    _, _, notes = run(minimal(BEGIN, follow, **STATE), tmp_path / "points.blocks.json")
    assert "inputs.points[0]: This slot needs a map point. [bad_value]" in notes
