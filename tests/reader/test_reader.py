"""Python to blocks: the blocks give back exactly the same Python, or the file is refused."""

import ast
import json
import random
from pathlib import Path
from typing import Any

import pytest
from fake_car import load
from modblocks import CASES, convert

PROGRAMS = sorted(CASES.rglob("*.py"))
MINIMAL = (CASES / "valid" / "minimal.py").read_text(encoding="utf-8")


def read(path: Path) -> dict[str, Any]:
    result = convert(str(path))
    assert result.returncode == 0, result.stderr.decode()
    program: dict[str, Any] = json.loads(result.stdout)
    return program


def write(program: dict[str, Any], path: Path) -> bytes:
    path.write_text(json.dumps(program), encoding="utf-8")
    result = convert(str(path), "--allow-empty")
    assert result.returncode == 0, result.stderr.decode()
    return result.stdout


def with_update(*lines: str) -> str:
    body = "\n".join(f"    {line}" for line in lines)
    source = MINIMAL.replace("def update():\n    pass", f"def update():\n{body}")
    assert source != MINIMAL
    return source


@pytest.mark.parametrize("path", PROGRAMS, ids=lambda p: p.name)
def test_shared_case_round_trip(path: Path, tmp_path: Path) -> None:
    program = read(path)
    assert write(program, tmp_path / "again.blocks.json") == path.read_bytes()
    saved = json.loads(path.with_name(f"{path.stem}.blocks.json").read_text(encoding="utf-8"))
    saved.pop("layout", None)
    # Code in a code block becomes blocks, and an empty variable block becomes an empty slot.
    if path.stem not in ("language", "lab_blank"):
        assert program == saved


def test_no_code_blocks_where_blocks_exist() -> None:
    for path in PROGRAMS:
        if path.stem != "top_code":
            text = json.dumps(read(path))
            assert "python.code" not in text and "python.expression" not in text


def test_windows_line_ends(tmp_path: Path) -> None:
    source = CASES / "valid" / "lab_d.py"
    path = tmp_path / "lab_d.py"
    path.write_bytes(b"\xef\xbb\xbf" + source.read_bytes().replace(b"\n", b"\r\n"))
    assert read(path) == read(source)


def expression(rng: random.Random, kind: str, depth: int) -> Any:
    """A random value made of math and logic blocks."""

    def part(kind: str) -> Any:
        return expression(rng, kind, depth - 1)

    if depth == 0:
        name = {"block": "variables.get", "inputs": {"name": rng.choice("ab")}}
        return rng.choice([name, rng.randint(-9, 9) if kind == "number" else rng.random() < 0.5])
    if kind == "number":
        block = rng.choice(["add", "subtract", "multiply", "divide", "remainder"])
        return {"block": f"math.{block}", "inputs": {"a": part("number"), "b": part("number")}}
    block = rng.choice(["and", "or", "not", "compare"])
    if block == "compare":
        operator = rng.choice(["<", "<=", "==", "!=", ">", ">="])
        inputs = {"a": part("number"), "operator": operator, "b": part("number")}
    elif block == "not":
        inputs = {"a": part("boolean")}
    else:
        inputs = {"a": part("boolean"), "b": part("boolean")}
    return {"block": f"logic.{block}", "inputs": inputs}


def with_parentheses(value: Any) -> str:
    """The value as Python that does not depend on operator order."""
    if not isinstance(value, dict):
        return str(value)
    inputs = value["inputs"]
    if "name" in inputs:
        return str(inputs["name"])
    name = value["block"].split(".")[1]
    signs = {"add": "+", "subtract": "-", "multiply": "*", "divide": "/", "remainder": "%"}
    sign = inputs.get("operator", signs.get(name, name))
    parts = [f"({with_parentheses(inputs[side])})" for side in "ab" if side in inputs]
    # Python keeps "a and b and c" as one operation, which "(a and b) and c" is not.
    if name in ("and", "or") and isinstance(inputs["a"], dict):
        if inputs["a"]["block"] == value["block"]:
            parts[0] = parts[0][1:-1]
    return f"not {parts[0]}" if name == "not" else f" {sign} ".join(parts)


def test_operator_order(tmp_path: Path) -> None:
    rng = random.Random(6)
    values = [expression(rng, rng.choice(["number", "boolean"]), depth % 5) for depth in range(400)]
    program = json.loads((CASES / "valid" / "minimal.blocks.json").read_text(encoding="utf-8"))
    program["variables"] = [{"name": "a", "value": 1}, {"name": "b", "value": 2}]
    program["program"]["update"] = [{"block": "text.print", "inputs": {"text": v}} for v in values]
    path = tmp_path / "order.py"
    path.write_bytes(write(program, tmp_path / "order.blocks.json"))
    update = next(
        n
        for n in ast.parse(path.read_bytes()).body
        if isinstance(n, ast.FunctionDef) and n.name == "update"
    )
    for statement, value in zip(update.body, values):
        printed = ast.parse(f"print({with_parentheses(value)})").body[0]
        assert ast.dump(statement) == ast.dump(printed)
    assert read(path)["program"]["update"] == program["program"]["update"]


def test_code_at_the_top_runs(capsys: pytest.CaptureFixture[str]) -> None:
    car, _ = load((CASES / "valid" / "top_code.py").read_text(encoding="utf-8"))
    car.frames(1)
    assert capsys.readouterr().out == "3.183098861837907\n0\n"


@pytest.mark.parametrize(
    ("source", "line", "code"),
    [
        (with_update("rc.drive.stop("), 11, "bad_python"),
        (with_update("rc.drive.stop()  # stop"), 11, "no_block"),
        (with_update("rc.drive.set_speed_angle(0.50, 0)"), 11, "no_block"),
        (with_update("rc.drive.set_speed_angle( 1, 0)"), 11, "no_block"),
        (with_update("speeds = [1, 2", "print(3)"), 11, "bad_python"),
        (with_update("if True"), 11, "bad_python"),
        (with_update("", "rc.drive.stop()"), 11, "no_block"),
        (MINIMAL.replace("def start():\n    pass\n\n\n", ""), 6, "no_block"),
        (MINIMAL.replace("rc.go()", "rc.go()\n    print(1)"), 17, "no_block"),
        (MINIMAL.replace("rc.go()", "pass"), 16, "no_block"),
        ("print(1)\n", 2, "no_block"),
        ("", 1, "no_block"),
    ],
)
def test_refused(source: str, line: int, code: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    path.write_text(source, encoding="utf-8")
    result = convert(str(path))
    assert result.returncode == 1
    assert result.stdout == b""
    first = result.stderr.decode().splitlines()[0]
    assert first.startswith(f"line {line}: ") and first.endswith(f"[{code}]")


@pytest.mark.parametrize(
    "line",
    [
        "print(1 < 2 < 3)",
        "print([n for n in [1, 2]])",
        "print(f'{1}')",
        'print("""text""")',
        "print(len([1, 2][0:1]))",
        "print(1, 2)",
        "print(lambda: 0)",
        "rc.drive.set_speed_angle(2, 0)",
        "rc.drive.set_speed_angle(angle=0, speed=1)",
        "print(missing)",
        "a = b = 1",
        "a: int = 1",
        "while True: break",
        "del rc",
        "rc.drive.stop(); rc.drive.stop()",
        'print("\\a")',
        "print(2**3)",
    ],
)
def test_code_without_a_block_stays_python(line: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    path.write_bytes(with_update(line).encode())
    program = read(path)
    text = json.dumps(program)
    assert "python.code" in text or "python.expression" in text
    assert write(program, tmp_path / "again.blocks.json") == path.read_bytes()
