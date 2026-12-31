"""Programs the generator must refuse, with the reported location and code."""

import copy
import json
from pathlib import Path
from typing import Any, Callable

import pytest
from modblocks import convert

BASE: dict[str, Any] = {
    "format": "racecar-neo-modblocks",
    "version": 1,
    "library": "v0.9.4-bot",
    "variables": [],
    "program": {"start": [], "update": [], "functions": []},
}


def block(name: str, /, **inputs: Any) -> dict[str, Any]:
    return {"block": name, "inputs": inputs}


def in_update(*blocks: Any) -> Callable[[dict[str, Any]], None]:
    return lambda file: file["program"].update(update=list(blocks))


def functions(**bodies: Any) -> Callable[[dict[str, Any]], None]:
    entries = [{"name": name, "body": body} for name, body in bodies.items()]
    return lambda file: file["program"].update(functions=entries)


def step(time: Any = 1, speed: Any = 0, angle: Any = 0) -> dict[str, Any]:
    return block("steps.add", time=time, speed=speed, angle=angle)


def divide(a: Any, b: Any) -> dict[str, Any]:
    return block("math.divide", a=a, b=b)


def item(index: Any) -> dict[str, Any]:
    return block("lists.item", index=index, list=[1, 2, 3])


def color_range(**changes: int) -> dict[str, Any]:
    limits = {"hue_min": 90, "hue_max": 120, "saturation_min": 50, "saturation_max": 255}
    return block("contours.range", **{**limits, "value_min": 50, "value_max": 255, **changes})


def run(name: str) -> dict[str, Any]:
    return block("functions.run", name=name)


PRESSED = block("controller.was_pressed", button="A")
AT = "program.update[0]"
PROBLEMS: list[tuple[str, Callable[[dict[str, Any]], None], str, str]] = [
    ("format", lambda f: f.update(format="scratch"), "format", "bad_format"),
    ("version", lambda f: f.update(version=2), "version", "bad_version"),
    ("library", lambda f: f.update(library="v1\nimport os"), "library", "bad_library"),
    ("extra field", lambda f: f.update(extra=1), "extra", "unknown_field"),
    ("no program", lambda f: f.pop("program"), "program", "bad_type"),
    ("no update", lambda f: f["program"].pop("update"), "program.update", "bad_type"),
    ("unknown block", in_update(block("drive.fly")), AT, "unknown_block"),
    ("inherited key", in_update(block("constructor")), AT, "unknown_block"),
    ("value stacked", in_update(PRESSED), AT, "bad_connection"),
    ("event stacked", in_update(block("event.start")), AT, "bad_connection"),
    (
        "statement as value",
        in_update(step(time=block("drive.stop"))),
        f"{AT}.inputs.time",
        "bad_connection",
    ),
    (
        "boolean as number",
        in_update(step(time=PRESSED)),
        f"{AT}.inputs.time",
        "bad_connection",
    ),
    ("speed high", in_update(step(speed=1.1)), f"{AT}.inputs.speed", "out_of_range"),
    ("angle low", in_update(step(angle=-1.1)), f"{AT}.inputs.angle", "out_of_range"),
    ("negative time", in_update(step(time=-1)), f"{AT}.inputs.time", "out_of_range"),
    ("text as number", in_update(step(time="1")), f"{AT}.inputs.time", "bad_value"),
    (
        "missing input",
        in_update(block("steps.add", time=1, speed=0)),
        f"{AT}.inputs.angle",
        "missing_input",
    ),
    ("extra input", in_update(block("drive.stop", x=1)), f"{AT}.inputs.x", "unknown_field"),
    (
        "bad button",
        in_update(block("text.print", text=block("controller.was_pressed", button="A)"))),
        f"{AT}.inputs.text.inputs.button",
        "bad_choice",
    ),
    (
        "part repeat",
        in_update({**block("logic.repeat", count=1.5), "bodies": {"do": []}}),
        f"{AT}.inputs.count",
        "bad_value",
    ),
    (
        "no body",
        in_update(block("logic.repeat", count=1)),
        f"{AT}.bodies.do",
        "missing_body",
    ),
    (
        "code in name",
        in_update(block("variables.set", name="x = 1; y", value=1)),
        f"{AT}.inputs.name",
        "bad_name",
    ),
    (
        "keyword name",
        in_update(block("variables.set", name="for", value=1)),
        f"{AT}.inputs.name",
        "reserved_name",
    ),
    (
        "helper name",
        in_update(block("variables.set", name="queue", value=1), block("steps.follow")),
        f"{AT}.inputs.name",
        "reserved_name",
    ),
    (
        "unset variable",
        in_update(block("text.print", text=block("variables.get", name="speed"))),
        f"{AT}.inputs.text.inputs.name",
        "unknown_variable",
    ),
    (
        "change before set",
        in_update(block("variables.change", change="increase", name="n", amount=1)),
        f"{AT}.inputs.name",
        "unknown_variable",
    ),
    (
        "count with a fraction",
        in_update({**block("logic.repeat", count=divide(4, 2)), "bodies": {"do": []}}),
        f"{AT}.inputs.count",
        "bad_value",
    ),
    (
        "position with a fraction inside",
        in_update(block("text.print", text=item(block("math.add", a=1, b=divide(4, 2))))),
        f"{AT}.inputs.text.inputs.index",
        "bad_value",
    ),
    (
        "text in math",
        in_update(block("text.print", text=divide("a", 2))),
        f"{AT}.inputs.text.inputs.a",
        "bad_value",
    ),
    (
        "number as list",
        in_update(block("lists.clear", list=divide(4, 2))),
        f"{AT}.inputs.list",
        "bad_connection",
    ),
    (
        "empty item",
        in_update(block("text.print", text=[1, None])),
        f"{AT}.inputs.text[1]",
        "empty_slot",
    ),
    (
        "hue too high",
        in_update(block("text.print", text=color_range(hue_max=180))),
        f"{AT}.inputs.text.inputs.hue_max",
        "out_of_range",
    ),
    (
        "color range as image",
        in_update(block("text.print", text=block("depth.center", depth=color_range()))),
        f"{AT}.inputs.text.inputs.depth",
        "bad_connection",
    ),
    (
        "library name",
        in_update(block("variables.set", name="rc_utils", value=1)),
        f"{AT}.inputs.name",
        "reserved_name",
    ),
    (
        "LED past the end",
        in_update(block("leds.set_one", index=84, color=[0, 0, 0])),
        f"{AT}.inputs.index",
        "out_of_range",
    ),
    ("empty code", in_update(block("python.code", code=" ")), f"{AT}.inputs.code", "bad_value"),
    (
        "two-line expression",
        in_update(block("text.print", text=block("python.expression", code="1\n2"))),
        f"{AT}.inputs.text.inputs.code",
        "bad_value",
    ),
    ("unknown function", in_update(run("go")), f"{AT}.inputs.name", "unknown_function"),
    (
        "self call",
        functions(a=[run("a")]),
        "program.functions[0].body[0].inputs.name",
        "function_loop",
    ),
    (
        "call loop",
        functions(a=[run("b")], b=[run("a")]),
        "program.functions[1].body[0].inputs.name",
        "function_loop",
    ),
    ("function start", functions(start=[]), "program.functions[0].name", "reserved_name"),
    (
        "variable twice",
        lambda f: f.update(variables=[{"name": "a", "value": 1}] * 2),
        "variables[1].name",
        "duplicate_name",
    ),
    (
        "starting value from a later variable",
        lambda f: f.update(
            variables=[
                {"name": "a", "value": block("variables.get", name="b")},
                {"name": "b", "value": 1},
            ]
        ),
        "variables[0].value.inputs.name",
        "unknown_variable",
    ),
    (
        "starting value with support code",
        lambda f: f.update(variables=[{"name": "a", "value": block("slam.position", part="x")}]),
        "variables[0].value",
        "bad_value",
    ),
    ("layout", lambda f: f.update(layout={"start": {"x": 1}}), "layout.start", "bad_type"),
]


@pytest.mark.parametrize(
    ("change", "path", "code"), [p[1:] for p in PROBLEMS], ids=[p[0] for p in PROBLEMS]
)
def test_problem(
    tmp_path: Path, change: Callable[[dict[str, Any]], None], path: str, code: str
) -> None:
    program = copy.deepcopy(BASE)
    change(program)
    file = tmp_path / "program.blocks.json"
    file.write_text(json.dumps(program), encoding="utf-8")
    result = convert(str(file))
    assert result.returncode == 1
    assert result.stdout == b""
    lines = result.stderr.decode().splitlines()
    assert any(line.startswith(f"{path}: ") and line.endswith(f"[{code}]") for line in lines), lines


@pytest.mark.parametrize(
    "change",
    [
        in_update(block("variables.set", name="queue", value=[])),
        in_update(
            {**block("logic.repeat", count=block("math.round", a=1.5)), "bodies": {"do": []}}
        ),
        in_update(block("text.print", text=item(block("math.add", a=1, b=-1)))),
    ],
    ids=["own queue", "rounded count", "whole sum as position"],
)
def test_accepted(tmp_path: Path, change: Callable[[dict[str, Any]], None]) -> None:
    program = copy.deepcopy(BASE)
    change(program)
    file = tmp_path / "program.blocks.json"
    file.write_text(json.dumps(program), encoding="utf-8")
    result = convert(str(file))
    assert result.returncode == 0, result.stderr.decode()


def test_base_program_converts(tmp_path: Path) -> None:
    file = tmp_path / "program.blocks.json"
    file.write_text(json.dumps(BASE), encoding="utf-8")
    assert convert(str(file)).returncode == 0
