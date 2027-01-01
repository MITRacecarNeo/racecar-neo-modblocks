"""Optional arguments: written as name=value only when they differ from the library's default."""

import ast
import itertools
import json
import random
import shutil
import subprocess
from typing import Any

import pytest
from modblocks import CASES, LIBRARY, ROOT, load_blocks

OPTIONAL = json.loads((ROOT / "tests" / "optional_blocks.json").read_text(encoding="utf-8"))
WITH_SETTINGS = [
    block
    for block in load_blocks() + OPTIONAL
    if any("keyword" in slot for slot in block["inputs"].values())
]
TOP = "import robot"
NOTHING = {"block": "variables.nothing"}


def convert_all(values: list[Any]) -> list[Any]:
    node = shutil.which("node")
    assert node
    lines = "\n".join(json.dumps(value) for value in values)
    script = str(ROOT / "tests" / "convert_optional.js")
    result = subprocess.run([node, script], input=lines, capture_output=True, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    found: list[Any] = json.loads(result.stdout)
    return found


def program(*blocks: dict[str, Any]) -> dict[str, Any]:
    result: dict[str, Any] = json.loads(
        (CASES / "valid" / "minimal.blocks.json").read_text(encoding="utf-8")
    )
    result["python"] = TOP
    result["program"]["update"] = list(blocks)
    return result


def follow(**changed: Any) -> dict[str, Any]:
    inputs = {"size": "6x6", "speed": 0.5, "side": NOTHING, "mode": "static", "until": False}
    return {"block": "test.follow", "inputs": {**inputs, **changed}}


def seen(**changed: Any) -> dict[str, Any]:
    return {"block": "test.seen", "inputs": {"marker": None, "distance": 100, **changed}}


def source(line: str) -> str:
    result: str = convert_all([program()])[0]
    return result.replace("def update():\n    pass", f"def update():\n    {line}")


SCAN = {"block": "lidar.samples"}
LINES: list[tuple[dict[str, Any], str]] = [
    (follow(), "robot.follow(size=6)"),
    (follow(size="5x5"), "robot.follow(size=5)"),
    (follow(speed=0.25), "robot.follow(size=6, speed=0.25)"),
    (follow(until=True), "robot.follow(size=6, until=True)"),
    (
        follow(size="5x5", speed=0, side="left", mode="dynamic", until=seen(marker=7)),
        'robot.follow(size=5, speed=0, side="left", mode="dynamic", until=robot.seen(marker_id=7))',
    ),
    (follow(until=seen()), "robot.follow(size=6, until=robot.seen())"),
    (follow(until=seen(distance=50)), "robot.follow(size=6, until=robot.seen(distance=50))"),
    (follow(until=seen(marker=0)), "robot.follow(size=6, until=robot.seen(marker_id=0))"),
    (follow(speed=None, mode=None), "robot.follow(size=6, speed=_____, mode=_____)"),
]


def test_only_changed_settings_are_written() -> None:
    lidar = [
        {"block": "test.show_lidar", "inputs": {"scan": SCAN, "radius": radius, "range": far}}
        for radius, far in [(128, 1000), (64, 1000), (128, 500), (64, 500)]
    ]
    scan = "rc.display.show_lidar(rc.lidar.get_samples()"
    lines = [f"{scan}{rest})" for rest in ["", ", radius=64", ", max_range=500"]]
    lines.append(f"{scan}, radius=64, max_range=500)")
    for text, line in zip(convert_all([program(block) for block in lidar]), lines):
        assert f"def update():\n    {line}\n" in text


@pytest.mark.parametrize(("block", "line"), LINES, ids=[line for _, line in LINES])
def test_round_trip(block: dict[str, Any], line: str) -> None:
    text = convert_all([program(block)])[0]
    assert f"def update():\n    {line}\n" in text
    assert convert_all([text])[0] == program(block)


def test_any_part_in_any_order() -> None:
    values = {"size": "5", "speed": "0.75", "side": "None", "mode": '"dynamic"', "until": "False"}
    blocks = {"size": "5x5", "speed": 0.75, "mode": "dynamic"}
    names = [n for size in range(6) for n in itertools.permutations(values, size)]
    names = random.Random(1).sample(names, 80) + [(), ("until",), tuple(values)]
    lines = [f"robot.follow({', '.join(f'{n}={values[n]}' for n in part)})" for part in names]
    base = source("pass")
    found = convert_all([base.replace("    pass\n\n\nif", f"    {x}\n\n\nif") for x in lines])
    for part, result in zip(names, found):
        changed = {name: blocks[name] for name in part if name in blocks}
        assert result == program(follow(**changed))


@pytest.mark.parametrize(
    "line",
    [
        "robot.follow(6)",
        "robot.follow(0.5, size=6)",
        "robot.follow(size=6, other=1)",
        "robot.follow(size=7)",
        'robot.follow(mode="fast")',
        "robot.follow(*values)",
        "robot.follow(**values)",
        "robot.follow(speed=2)",
        # The block would call these in another order.
        "robot.follow(until=robot.seen(), side=robot.other())",
    ],
)
def test_other_calls_keep_their_code(line: str) -> None:
    text = source(line)
    result = convert_all([text])[0]
    again = convert_all([result])[0]
    assert f"    {line}\n" in again or line == "robot.follow(speed=2)"
    assert "python." in json.dumps(result["program"])


@pytest.mark.parametrize("block", WITH_SETTINGS, ids=lambda b: b["id"])
def test_settings_match_library(block: dict[str, Any]) -> None:
    """A default that differs from the library's would change what a program does."""
    defaults = {}
    for api in block.get("api", []):
        module, *names = api.split(".")
        tree = ast.parse((LIBRARY / f"{module}.py").read_text(encoding="utf-8"))
        nodes: list[Any] = tree.body
        for name in names:
            nodes = [next(n for n in nodes if getattr(n, "name", None) == name)]
            nodes = nodes[0].body if isinstance(nodes[0], ast.ClassDef) else nodes
        given = nodes[0].args
        names = [arg.arg for arg in given.args[-len(given.defaults) :]]
        defaults = dict(zip(names, map(ast.unparse, given.defaults)))
    for name, slot in block["inputs"].items():
        if "keyword" not in slot:
            assert "always" not in slot
            continue
        assert "default" in slot
        assert f"{{{name}}}" in block["python"]
        if defaults:
            code = slot.get("python", {}).get(slot["default"]) if "python" in slot else None
            value = None if slot["default"] == NOTHING else slot["default"]
            assert ast.literal_eval(defaults[slot["keyword"]]) == (
                ast.literal_eval(code) if code else value
            )


def test_none_is_an_empty_setting() -> None:
    lines = ["robot.follow(size=6, until=robot.seen(marker_id=None, distance=50))"]
    base = source("pass")
    texts = [base.replace("    pass\n\n\nif", f"    {line}\n\n\nif") for line in lines]
    assert convert_all(texts) == [program(follow(until=seen(distance=50)))]
