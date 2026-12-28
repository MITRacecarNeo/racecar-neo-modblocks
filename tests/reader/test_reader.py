"""Python to blocks: the blocks give back exactly the same Python, or the file is refused."""

import ast
import contextlib
import io
import json
import random
from pathlib import Path
from typing import Any

import pytest
from fake_car import Button, load
from modblocks import CASES, convert

UTILS = "import racecar_utils as rc_utils\n"
PROGRAMS = [
    path
    for path in sorted(CASES.rglob("*.py"))
    if path.with_name(f"{path.stem}.blocks.json").exists()
]
HANDWRITTEN = sorted((CASES / "handwritten").glob("*.py"))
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
        if path.stem not in ("top_code", "top_setup"):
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
    assert capsys.readouterr().out == "3.183098861837907\nFalse\n0\n"


@pytest.mark.parametrize(
    ("source", "line", "code"),
    [
        (with_update("rc.drive.stop("), 11, "bad_python"),
        (with_update("speeds = [1, 2", "print(3)"), 11, "bad_python"),
        (with_update("if True"), 11, "bad_python"),
        ("print(1)\n", 1, "missing_line"),
        ("", 1, "missing_line"),
        (MINIMAL.replace("rc.go()", "pass"), 15, "missing_line"),
        (MINIMAL.replace("rc.go()", "rc.go()\n    print(1)"), 17, "no_block"),
        (MINIMAL.replace("start, update", "update, start"), 15, "no_block"),
        (MINIMAL.replace("def start():\n    pass\n\n\n", ""), 11, "unknown_function"),
        (MINIMAL.replace("def start", "count = 1\n\n\ndef start") + "count = 2\n", 20, "no_block"),
        (MINIMAL.replace("def start", "count = start()\n\n\ndef start"), 6, "no_block"),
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
        "print(f'{1:.2f}')",
        'print("""text""")',
        "print(len([1, 2][0:1]))",
        'print(1, 2, sep="")',
        "print(lambda: 0)",
        "rc.drive.set_speed_angle(2, 0)",
        "rc.drive.set_speed_angle(angle=0, speed=1)",
        "print(missing)",
        "a = b = missing",
        "a, b = b, a",
        "while True: break",
        "del rc",
        'print("\\a")',
        "print(2 // 3)",
    ],
)
def test_code_without_a_block_stays_python(line: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    path.write_bytes(with_update(line).encode())
    program = read(path)
    text = json.dumps(program)
    assert "python.code" in text or "python.expression" in text
    assert write(program, tmp_path / "again.blocks.json") == path.read_bytes()


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("rc.drive.set_speed_angle( 1,0 )", "rc.drive.set_speed_angle(1, 0)"),
        (
            "rc.drive.set_speed_angle(\n        1,\n        0,\n    )",
            "rc.drive.set_speed_angle(1, 0)",
        ),
        ("rc.drive.set_speed_angle(.50, 1.0)", "rc.drive.set_speed_angle(0.5, 1)"),
        ("rc.drive.stop()  # Stop", "# Stop\n    rc.drive.stop()"),
        ("rc.drive.stop(); rc.drive.stop()", "rc.drive.stop()\n    rc.drive.stop()"),
        ("print('it\\'s')", 'print("it\'s")'),
        ("print('a' \"b\")", 'print("ab")'),
        ("x = y = 0", "x = 0\n    y = 0"),
        ("x, y = 1, 'a'", 'x = 1\n    y = "a"'),
        ("x: float = 1.5", "x = 1.5"),
        ("if (1 < 2): rc.drive.stop()", "if 1 < 2:\n        rc.drive.stop()"),
        ("for i in [1, 2]:\n        print(i)", "for i in list([1, 2]):\n        print(i)"),
        ("for i in range(3):\n        print(i)", "for i in list(range(3)):\n        print(i)"),
        ('"""Text."""\n    rc.drive.stop()', "# Text.\n    rc.drive.stop()"),
        (
            "if True:\n        pass\n    elif False:\n        rc.drive.stop()",
            "if True:\n        pass\n    else:\n        if False:\n            rc.drive.stop()",
        ),
    ],
)
def test_other_ways_to_write(source: str, expected: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    path.write_bytes(with_update(source).encode())
    program = read(path)
    result = write(program, tmp_path / "again.blocks.json").decode()
    assert f"def update():\n    {expected}\n\n\nif" in result
    code = json.dumps(program["program"])
    assert "python.code" not in code
    assert "python.expression" not in code or "range(3)" in source


def test_comment_after_elif(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    lines = ["if True:", "    print(1)", "elif False:", "    print(2)", "# Next", "print(3)"]
    path.write_bytes(with_update(*lines).encode())
    blocks = [block["block"] for block in read(path)["program"]["update"]]
    assert blocks == ["logic.if", "python.comment", "text.print"]


def with_start(*lines: str) -> str:
    body = "\n".join(f"    {line}" for line in lines)
    source = with_update("global speed", "speed += 1", "print(speed)")
    return source.replace("def start():\n    pass", f"global speed\n\n\ndef start():\n{body}")


def test_global_outside_functions(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    source = with_update("print(1)").replace("def start", "global count\ncount = 1\n\n\ndef start")
    path.write_bytes(source.encode())
    program = read(path)
    assert program["variables"] == [{"name": "count", "value": 1}]
    assert "python" not in program


def test_variable_first_set_in_start(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    path = tmp_path / "program.py"
    lines = ["global speed", "global angle", "rc.drive.stop()", "speed = 0.5", "angle = speed"]
    path.write_bytes(with_start(*lines).encode())
    program = read(path)
    nothing = {"block": "variables.nothing"}
    assert program["variables"] == [{"name": n, "value": nothing} for n in ("speed", "angle")]
    result = write(program, tmp_path / "again.blocks.json")
    outputs = []
    for source in (path.read_bytes(), result):
        car, _ = load(source.decode())
        car.frames(2)
        outputs.append(capsys.readouterr().out)
    assert outputs == ["1.5\n2.5\n"] * 2


@pytest.mark.parametrize(
    "lines",
    [
        ["global speed", "print(speed)", "speed = 1"],
        ["global speed", "speed = speed"],
        ["global speed", "update()", "speed = 1"],
        ["global speed", "if rc.controller.was_pressed(rc.controller.Button.A):", "    speed = 1"],
        ["speed = 1"],
    ],
)
def test_variable_without_a_first_value(lines: list[str], tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    path.write_bytes(with_start(*lines).encode())
    program = read(path)
    assert program["variables"] == []
    assert write(program, tmp_path / "again.blocks.json").count(b"global speed") >= 1


def kept(path: Path) -> list[str]:
    """The lines about code without a block."""
    result = convert(str(path))
    assert result.returncode == 0, result.stderr.decode()
    return result.stderr.decode().splitlines()


def test_list_of_kept_code(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    lines = ["x = 1", "while x < 3:", "    x += 1", "rc.drive.set_speed_angle(x // 1, 0)"]
    source = with_update(*lines).replace("def start", "rc.drive.stop()\n\n\ndef start")
    path.write_bytes(source.encode())
    assert kept(path) == [
        "Python code without a block:",
        "line 6: rc.drive.stop()",
        "lines 15-16: while x < 3:",
        "line 17: x // 1",
    ]
    path.write_bytes(with_update("rc.drive.stop()").encode())
    assert kept(path) == []


def test_missing_global_line(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    source = with_update("count = 1", "print(count)")
    path.write_bytes(source.replace("def start", "count = 0\n\n\ndef start").encode())
    first = 'line 14: Add "global count" to this function, or rename "count". [local_name]'
    assert kept(path) == [first, "Python code without a block:", "line 6: count = 0"]
    program = read(path)
    assert program["python"].endswith("count = 0") and program["variables"] == []
    assert b"global" not in write(program, tmp_path / "again.blocks.json")


@pytest.mark.parametrize(
    "header",
    [
        "import racecar_core\nrc = racecar_core.create_racecar()  # The car",
        "import racecar_core  # The library\nrc  =  racecar_core.create_racecar()",
        "import racecar_utils as rc_utils  # Tools\nimport math\nimport racecar_core\n"
        "rc = racecar_core.create_racecar()",
        "import racecar_core\nimport math\nimport racecar_utils as rc_utils  # Tools\n"
        "rc = racecar_core.create_racecar()",
    ],
)
@pytest.mark.parametrize("line", ["rc.drive.stop()", "limit = 1"])
def test_library_lines_are_written_once(header: str, line: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    rest = MINIMAL[MINIMAL.index("def start") :]
    if "rc_utils" in header:
        rest = rest.replace("pass", "print(rc_utils.clamp(3, 0, 1))")
    path.write_bytes(f"{header}\n{line}\n\n\n{rest}".encode())
    result = write(read(path), tmp_path / "again.blocks.json").decode()
    assert result.count("import racecar_core") == result.count("create_racecar()") == 1
    assert result.count("import racecar_utils") <= 1
    assert all(note in result for note in ("The car", "The library", "Tools") if note in header)
    assert outcome(result) == outcome(path.read_text(encoding="utf-8"))
    path.write_bytes(result.encode())
    assert write(read(path), tmp_path / "again.blocks.json").decode() == result


def test_text_over_several_lines(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    lines = [
        "if True:",
        '    text = """One',
        "two",
        "",
        "        three",
        '   """',
        "    print(text)",
    ]
    body = "\n".join(f"    {line}" if i in (0, 1, 6) else line for i, line in enumerate(lines))
    path.write_bytes(MINIMAL.replace("    pass\n\n\nif", f"{body}\n\n\nif").encode())
    program = read(path)
    assert program["program"]["update"][0]["block"] == "logic.if"
    assert write(program, tmp_path / "again.blocks.json") == path.read_bytes()


# Lines for random programs, by the place that they can go to.
TOP_LINES = [
    "a = b + 1",
    "a, b = b, a + 1",
    "b = double(a)",
    "b = items[-1]",
    "items.append(a)",
    "items = [a, b]",
    "if a > 1:\n    b = 5",
    "print(a, b, items)",
    "print(show())",
    "width = rc.camera.get_width()",
    "a = len(items)",
    "handlers = [show]",
    "handlers = [lambda: a + b]",
    "print(handlers[0]())",
    "a += 1",
    "def show():\n    global a\n    a += 1\n    return a",
    "def show():\n    b = a\n    return b",
    'text = """x\n    y"""\nprint(text)',
    "for a in range(3):\n    items.append(a)",
]
UPDATE_LINES = [
    "a += 1",
    "global b\nb = a",
    "c = a\nprint(c)",
    "items.append(a)",
    "a, c = b, a",
    "print(f'{a} {b}')",
    'c = "=" * 3 + str(a)\nprint(f"{c}: {b!r}", -a, a ** 2, int(b / 2))',
    "(a, c) = (b, a)\nprint(c)",
    "[a, b] = [b, a]",
    "if a is None:\n    b = 1",
    "print(items)",
    "show()",
    "print(double(b))",
    'print("""x\n  y""")',
    "del items[0]",
    "for a in items:\n    print(a)",
    "while a < 3:\n    a += 1",
    "try:\n    a = 1 // 0\nexcept ZeroDivisionError:\n    a = 0",
    "if a > 2:\n    a = 0\nelif b:\n    print(b)",
]


def random_program(rng: random.Random) -> str:
    top = ["a = 1", "b = 2", "items = [3]", "def double(value):\n    return value * 2"]
    top += ["handlers = [abs]", "def show():\n    print(a)", *rng.sample(TOP_LINES, 3)]
    update = [f"global {name}" for name in ("a", "items") if rng.random() < 0.7]
    update += rng.sample(UPDATE_LINES, 4)
    start = rng.sample(UPDATE_LINES, 1)
    source = MINIMAL.replace("def start", "\n".join(top) + "\n\n\ndef start")
    for name, lines in (("start", start), ("update", update)):
        body = "\n".join(lines).replace("\n", "\n    ")
        source = source.replace(f"def {name}():\n    pass", f"def {name}():\n    {body}")
    return source


def is_python(source: str) -> bool:
    """False when a global line comes after a use of the name."""
    try:
        compile(source, "program.py", "exec")
    except SyntaxError:
        return False
    return True


def outcome(source: str) -> tuple[str, list[Any]]:
    """What the program prints, up to the error that stops it, and what it drives."""
    output = io.StringIO()
    log: list[Any] = []
    with contextlib.redirect_stdout(output):
        try:
            car, _ = load(source)
            log = car.log
            car.frames(3)
        except Exception as error:
            print(type(error).__name__)
    return output.getvalue(), log


@pytest.mark.parametrize("seed", range(40))
def test_random_program(seed: int, tmp_path: Path) -> None:
    rng = random.Random(seed)
    source = random_program(rng)
    while not is_python(source):
        source = random_program(rng)
    path = tmp_path / "program.py"
    path.write_bytes(source.encode())
    result = write(read(path), tmp_path / "again.blocks.json")
    assert outcome(result.decode()) == outcome(source), source
    path.write_bytes(result)
    assert write(read(path), tmp_path / "again.blocks.json") == result


@pytest.mark.parametrize(
    ("source", "expected", "block"),
    [
        ("rc_utils.find_contours(x, *y)", "rc_utils.find_contours(x, y[0], y[1])", "contours.find"),
        ("rc_utils.find_contours(x, y[1][0], y[1][1])", "", "contours.find"),
        ("rc_utils.find_contours(x, y[0], y[2])", "", "python.expression"),
        ("rc_utils.find_contours(x, y()[0], y()[1])", "", "python.expression"),
        ("rc_utils.crop(x, y[0], y[1])", "", "images.crop_to"),
        ("x is None", "", "images.missing"),
        ("-x", "", "math.negative"),
        ("-x ** -y", "-(x ** -y)", "math.negative"),
        ("(-x) ** 2", "", "math.power"),
        ("(x ** y) ** 2", "", "math.power"),
        ("'a' + str(x)", '"a" + str(x)', "text.add"),
        ("f'{x} {{}} \"{y}\"'", 'f"{x} {{}} \\"{y}\\""', "text.join"),
        ("f'{x[0]}: {y or 1}'", 'f"{x[0]}: {y or 1}"', "text.join"),
    ],
)
def test_lab_values(source: str, expected: str, block: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    code = with_update("x = y = 1", f"x = {source}")
    path.write_bytes(code.replace("racecar_core\n", f"racecar_core\n{UTILS}", 1).encode())
    program = read(path)
    assert program["program"]["update"][-1]["inputs"]["value"]["block"] == block
    result = write(program, tmp_path / "again.blocks.json").decode()
    assert f"    x = {expected or source}\n" in result


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("draw_contour(x, y)", "draw_contour(x, y, rc_utils.ColorBGR.green.value)"),
        ("draw_circle(x, y)", "draw_circle(x, y, rc_utils.ColorBGR.yellow.value, 6)"),
        (
            "draw_circle(x, (1, 2), rc_utils.ColorBGR.red.value)",
            "draw_circle(x, (1, 2), rc_utils.ColorBGR.red.value, 6)",
        ),
    ],
)
def test_left_out_arguments(source: str, expected: str, tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    code = with_update("x = y = 1", f"rc_utils.{source}")
    path.write_bytes(code.replace("racecar_core\n", f"racecar_core\n{UTILS}", 1).encode())
    program = read(path)
    assert "python." not in json.dumps(program)
    result = write(program, tmp_path / "again.blocks.json").decode()
    assert f"    rc_utils.{expected}\n" in result


def test_two_names_in_parentheses_are_local(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    source = with_update("(x, y) = (1, 2)", "print(x)").replace("def start", "x = 0\n\n\ndef start")
    path.write_bytes(source.encode())
    assert 'Add "global x"' in kept(path)[0]
    assert b"global" not in write(read(path), tmp_path / "again.blocks.json")


def test_loop_that_changes_its_list_stays_code(tmp_path: Path) -> None:
    path = tmp_path / "program.py"
    lines = ["items = [1]", "for item in items:", "    items.append(item)"]
    path.write_bytes(with_update(*lines).encode())
    program = read(path)
    assert program["program"]["update"][1]["block"] == "python.code"
    assert write(program, tmp_path / "again.blocks.json") == path.read_bytes()


class Meaning(ast.NodeTransformer):
    """Python without the differences that the reader allows."""

    def visit_Constant(self, node: ast.Constant) -> ast.AST:
        if isinstance(node.value, float) and node.value.is_integer():
            return ast.Constant(int(node.value))
        return node

    def visit_For(self, node: ast.For) -> ast.AST:
        self.generic_visit(node)
        if isinstance(node.iter, ast.Call) and ast.dump(node.iter.func) == ast.dump(
            ast.parse("list", mode="eval").body
        ):
            node.iter = node.iter.args[0]
        return node

    def generic_visit(self, node: ast.AST) -> ast.AST:
        super().generic_visit(node)
        for field in ("body", "orelse"):
            lines = getattr(node, field, None)
            if isinstance(lines, list):
                setattr(node, field, [x for line in lines for x in self.simple(line)])
        return node

    def simple(self, line: ast.AST) -> list[ast.AST]:
        if isinstance(line, (ast.Pass, ast.Global)):
            return []
        if isinstance(line, ast.Expr) and isinstance(line.value, ast.Constant):
            return []
        if isinstance(line, ast.Assign):
            target = line.targets[0]
            if isinstance(target, ast.Tuple) and isinstance(line.value, ast.Tuple):
                pairs = zip(target.elts, line.value.elts)
                return [ast.Assign([name], value) for name, value in pairs]
            return [ast.Assign([name], line.value) for name in line.targets]
        return [line]


def meaning(source: bytes) -> dict[str, str]:
    """Each function, class, variable, and other line at the top level."""
    result = {}
    body = Meaning().visit(ast.parse(source)).body
    for i, line in enumerate(body):
        name = getattr(line, "name", "")
        if isinstance(line, ast.FunctionDef):
            line.returns = None
        if isinstance(line, ast.Assign):
            name = ast.dump(line.targets[0])
        result[name or ast.dump(line)] = ast.dump(line)
        assert len(result) == i + 1
    return result


def assert_every_line(source: str, result: str) -> None:
    """No line is lost. Blocks write a few lines in another way."""
    changed = {
        "count = frames // 10  # A new variable, because there is no global line",
        "global first, frames",
        "elif not first:",
        "rc.set_start_update(start, update, None)",
    }
    lines = [line.strip() for line in result.splitlines()]
    missing = {line.strip() for line in source.splitlines()} - set(lines)
    assert missing == changed
    assert {"count = frames // 10", "global frames, first", "if not first:"} <= set(lines)


@pytest.mark.parametrize("path", HANDWRITTEN, ids=lambda p: p.name)
def test_handwritten(path: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    program = read(path)
    result = write(program, tmp_path / "again.blocks.json")
    if path.stem == "kept_code":
        assert_every_line(path.read_text(encoding="utf-8"), result.decode())
    else:
        assert meaning(result) == meaning(path.read_bytes())
    again = tmp_path / "again.py"
    again.write_bytes(result)
    assert write(read(again), tmp_path / "third.blocks.json") == result

    runs = []
    for source in (path.read_bytes(), result):
        capsys.readouterr()
        car, _ = load(source.decode())
        for button in (Button.A, Button.B, Button.A, None):
            car.frames(50, press=button)
        runs.append((car.log, capsys.readouterr().out))
    assert runs[0] == runs[1]
    assert len(set(runs[0][0])) > 2


@pytest.mark.parametrize("path", PROGRAMS, ids=lambda p: p.name)
def test_reformatted_case(path: Path, tmp_path: Path) -> None:
    """Python's own formatter drops comments and changes quotes, blank lines, and elif."""
    source = tmp_path / path.name
    source.write_text(ast.unparse(ast.parse(path.read_bytes())), encoding="utf-8")
    result = write(read(source), tmp_path / "again.blocks.json")
    assert meaning(result) == meaning(path.read_bytes())
