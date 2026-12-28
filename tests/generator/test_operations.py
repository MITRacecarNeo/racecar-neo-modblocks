"""Comparison, math, variable, and list blocks."""

import ast
import json
import random
import re
from pathlib import Path
from typing import Any

import pytest
from fake_car import Button, load
from fake_simulator import FakeSimulator
from modblocks import CASES, convert, load_blocks

QUEUE = CASES / "valid" / "lab_d_queue.py"
CATEGORIES = {"logic", "math", "variable", "list", "text"}
BLOCKS = [
    b
    for b in load_blocks()
    if b["kind"] == "value" and (b["category"] in CATEGORIES or b["id"] == "images.found")
]
EXPRESSIONS = 300
LEAVES: dict[str, list[Any]] = {
    "number": [0, 2, -4, 0.5, -1.5],
    "boolean": [True, False],
    "text": ["", "a"],
    "list": [[], [1, -2]],
}


def expression(kind: str, depth: int, rng: random.Random) -> tuple[Any, str]:
    """A random value of a type, and its Python with parentheses around every part."""
    if kind == "any":
        kind = rng.choice(list(LEAVES))
    if depth == 0:
        leaf = rng.choice(LEAVES[kind])
        return leaf, f"({leaf!r})"
    block = rng.choice([b for b in BLOCKS if b["returns"] in (kind, "any")])
    inputs, code = {}, {}
    for name, slot in block["inputs"].items():
        if slot["type"] == "choice":
            inputs[name] = rng.choice(slot["options"])
            code[name] = slot.get("python", {}).get(inputs[name], inputs[name])
        elif slot["type"] == "variable":
            inputs[name] = code[name] = "x"
        elif slot["type"] == "code":
            inputs[name] = code[name] = rng.choice(["x or 1", "x if x else 2", "x < 3"])
        elif slot.get("integer"):
            inputs[name], code[name] = 1, "1"
        else:
            inputs[name], code[name] = expression(slot["type"], depth - 1, rng)
    text = re.sub(r"\{(\w+)\}", lambda match: code[match[1]], block["python"])
    return {"block": block["id"], "inputs": inputs}, f"({text})"


class Flatten(ast.NodeTransformer):
    """Python reads "a and b and c" as one operation; so is "(a and b) and c"."""

    def visit_BoolOp(self, node: ast.BoolOp) -> ast.BoolOp:
        self.generic_visit(node)
        first = node.values[0]
        if isinstance(first, ast.BoolOp) and type(first.op) is type(node.op):
            node.values[:1] = first.values
        return node


def structure(code: str) -> str:
    return ast.dump(Flatten().visit(ast.parse(code)))


def test_parentheses_keep_the_block_order(tmp_path: Path) -> None:
    rng = random.Random(1)
    pairs = [
        expression(rng.choice(list(LEAVES)), rng.randint(1, 4), rng) for _ in range(EXPRESSIONS)
    ]
    program = {
        "format": "racecar-neo-modblocks",
        "version": 1,
        "library": "v0.9.3-bot",
        "variables": [{"name": "x", "value": 1}],
        "program": {
            "start": [{"block": "text.print", "inputs": {"text": value}} for value, _ in pairs],
            "update": [],
            "functions": [],
        },
    }
    file = tmp_path / "program.blocks.json"
    file.write_text(json.dumps(program), encoding="utf-8")
    result = convert(str(file))
    assert result.returncode == 0, result.stderr.decode()
    lines = [line.strip() for line in result.stdout.decode().splitlines() if "print(" in line]
    assert len(lines) == EXPRESSIONS
    for line, (_, expected) in zip(lines, pairs):
        assert structure(line) == structure(f"print({expected})")


def test_own_queue_drives_like_the_step_blocks() -> None:
    cars = []
    for path in (QUEUE, CASES / "valid" / "lab_d.py"):
        car, _ = load(path.read_text(encoding="utf-8"))
        car.frames(900, press=Button.A)
        cars.append(car)
    assert cars[0].log == cars[1].log
    assert len(cars[0].steps()) == 6


def test_own_queue_in_fake_simulator() -> None:
    with FakeSimulator(QUEUE) as simulator:
        simulator.frames(900, press=Button.A)
        output = simulator.exit()
    commands = [simulator.log[0]]
    commands += [b for a, b in zip(simulator.log, simulator.log[1:]) if a != b]
    assert commands == [(0.5, 0), (0.5, 1), (0.5, 0), (0.5, -1), (0.5, 0), (0, 0)]
    assert "Error" not in output


def test_operations_case(capsys: pytest.CaptureFixture[str]) -> None:
    car, names = load((CASES / "valid" / "operations.py").read_text(encoding="utf-8"))
    assert capsys.readouterr().out.splitlines() == [
        *("[[0, [1.5]], 10, 2, -4, 'end']", "end", "True", "4"),
        *("[0, [1.5]]", "10", "2", "-4"),
    ]
    car.frames(1)
    first = ["2.0", "1", "2", "0.33", "4", "[1, 2]", "3", "first frame", "map is on"]
    assert capsys.readouterr().out.splitlines() == first
    car.slam.turn_off()
    car.frames(2)
    assert capsys.readouterr().out.splitlines()[-1] == "later frame"
    assert names["count"] == 3
