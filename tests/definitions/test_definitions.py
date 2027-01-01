"""Block definitions: complete, consistent, and matched to the pinned library."""

import ast
import json
import re
from enum import IntEnum
from typing import Any

import pytest
from fake_car import (
    Button,
    Camera,
    Controller,
    Display,
    Drive,
    FakeCar,
    Led,
    Lidar,
    Nav,
    Physics,
    Side,
    Slam,
    Telemetry,
    Vision,
)
from modblocks import CASES, DEFINITIONS, LIBRARY, load_blocks, load_helpers

BLOCKS = load_blocks()
HELPERS = load_helpers()
CATEGORIES = json.loads((DEFINITIONS / "categories.json").read_text(encoding="utf-8"))
NO_BLOCKS = json.loads((DEFINITIONS / "no_blocks.json").read_text(encoding="utf-8"))
KINDS = {"event", "statement", "container", "value"}


def library_tree(module: str) -> ast.Module:
    path = LIBRARY / f"{module}.py"
    assert path.exists(), "Run: python scripts/fetch_library.py"
    return ast.parse(path.read_text(encoding="utf-8"))


def library_class(module: str, name: str) -> ast.ClassDef:
    tree = library_tree(module)
    return next(n for n in ast.walk(tree) if isinstance(n, ast.ClassDef) and n.name == name)


def parameters(module: str, name: str, method: str) -> list[str]:
    body = library_class(module, name).body
    function = next(n for n in body if isinstance(n, ast.FunctionDef) and n.name == method)
    return [arg.arg for arg in function.args.args]


def luminance(color: str) -> float:
    parts = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    red, green, blue = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


@pytest.mark.parametrize("category", CATEGORIES, ids=lambda c: c["id"])
def test_category_contrast(category: dict[str, str]) -> None:
    low, high = sorted((luminance(category["fill"]), luminance(category["text"])))
    assert (high + 0.05) / (low + 0.05) >= 4.5
    assert category["icon"]


def test_ids_are_unique() -> None:
    ids = [block["id"] for block in BLOCKS]
    assert len(ids) == len(set(ids))


@pytest.mark.parametrize("block", BLOCKS, ids=lambda b: b["id"])
def test_definition(block: dict[str, Any]) -> None:
    assert re.fullmatch(r"[a-z]+\.[a-z_]+", block["id"])
    assert block["kind"] in KINDS
    assert block["category"] in {category["id"] for category in CATEGORIES}
    assert block["support"] and set(block["support"]) <= {"sim", "car"}
    assert ("returns" in block) == (block["kind"] == "value")
    assert ("bodies" in block) == (block["kind"] == "container")
    assert ("python" in block) != ("bodies" in block)

    templates = [block["python"]] if "python" in block else [b["python"] for b in block["bodies"]]
    used = set(re.findall(r"\{(\w+)\}", " ".join(templates)))
    assert used == set(block["inputs"])
    main = {name for name, slot in block["inputs"].items() if not slot.get("more")}
    assert set(re.findall(r"\{(\w+)\}", block["label"])) == main
    for name in set(block["inputs"]) - main:
        assert block["inputs"][name]["label"] and (
            "keyword" in block["inputs"][name] or block["inputs"][name].get("trailing")
        )
    assert block.get("needs") in {None, *(other["id"] for other in BLOCKS)}
    assert set(block.get("helpers", [])) <= {helper["name"] for helper in HELPERS}


def test_items_that_can_be_left_out_come_last() -> None:
    for block in BLOCKS:
        places = [slot.get("trailing", False) for slot in block["inputs"].values()]
        assert places == sorted(places)


def test_arguments_without_a_name_come_first() -> None:
    """One that can be left out would shift the place of every later one."""
    for block in BLOCKS:
        slots = [slot for slot in block["inputs"].values() if "keyword" in slot]
        places = [slot.get("positional", False) for slot in slots]
        assert places == sorted(places, reverse=True)
        assert all(slot.get("always") for slot in slots[: max(0, sum(places) - 1)])


@pytest.mark.parametrize("helper", HELPERS, ids=lambda h: h["name"])
def test_helper(helper: dict[str, Any]) -> None:
    ast.parse("\n".join(helper["python"]))
    assert set(helper["requires"]) <= {other["name"] for other in HELPERS}


@pytest.mark.parametrize("api", sorted({api for b in BLOCKS for api in b.get("api", [])}))
def test_library_has_call(api: str) -> None:
    module, *names = api.split(".")
    if len(names) == 2:
        parameters(module, *names)
    else:
        functions = [n.name for n in library_tree(module).body if isinstance(n, ast.FunctionDef)]
        assert names[0] in functions


def public_functions(module: str) -> set[str]:
    tree = library_tree(module)
    names = [n.name for n in tree.body if isinstance(n, ast.FunctionDef)]
    functions = {f"{module}.{name}" for name in names if name[0] != "_"}
    for node in tree.body:
        if isinstance(node, ast.ClassDef) and node.name[0] != "_":
            methods = [n.name for n in node.body if isinstance(n, ast.FunctionDef)]
            functions |= {f"{module}.{node.name}.{name}" for name in methods if name[0] != "_"}
    return functions


def test_every_function_has_a_block_or_a_reason() -> None:
    with_block = {api for block in BLOCKS for api in block.get("api", [])}
    without = {entry["api"] for entry in NO_BLOCKS}
    assert all(entry["reason"] for entry in NO_BLOCKS)
    assert not with_block & without
    modules = {path.stem for path in LIBRARY.glob("*.py")}
    assert modules, "Run: python scripts/fetch_library.py"
    # An entry without a dot is a whole module.
    left_out = {api for api in without if "." not in api}
    assert left_out <= modules
    functions = set().union(*(public_functions(module) for module in modules - left_out))
    listed = (with_block | without) - left_out
    assert functions == {api for api in listed if api.split(".")[0] in modules}


def test_code_with_an_operator_has_an_order() -> None:
    for block in BLOCKS:
        if block["kind"] == "value":
            code = re.sub(r"\{\w+\}", "x", block["python"]).replace("x x x", "x < x")
            loose = isinstance(
                ast.parse(code, mode="eval").body, (ast.BinOp, ast.BoolOp, ast.Compare, ast.UnaryOp)
            )
            assert ("order" in block) == (loose or block["id"] == "python.expression")


def enum_names(module: str, name: str) -> set[str]:
    body = library_class(module, name).body
    targets = [t for n in body if isinstance(n, ast.Assign) for t in n.targets]
    return {t.id for t in targets if isinstance(t, ast.Name)}


def test_colors_match_library() -> None:
    for block in BLOCKS:
        if "color" in block["inputs"] and block["inputs"]["color"]["type"] == "choice":
            name = "TerminalColor" if "TerminalColor" in block["python"] else "ColorBGR"
            colors = block["inputs"]["color"]["python"].values()
            assert set(colors) == enum_names("racecar_utils", name)


def test_navigation_status_words_match_library() -> None:
    choice = next(b for b in BLOCKS if b["id"] == "nav.status_is")["inputs"]["status"]
    words = {code: word for word, code in choice["python"].items()}
    assigned = [n for n in library_class("nav", "Nav").body if isinstance(n, ast.Assign)]
    assert words == {
        f"rc.nav.{ast.unparse(n.targets[0])}": ast.literal_eval(n.value) for n in assigned
    }
    assert words == {f"rc.nav.{name}": word for name, word in vars(Nav).items() if name.isupper()}


def test_choice_code_covers_every_option() -> None:
    for block in BLOCKS:
        for choice in block["inputs"].values():
            if "python" in choice:
                assert list(choice["python"]) == choice["options"]
            if "default" in choice and choice["type"] == "choice":
                # Without a default of its own, an optional argument starts empty.
                empty = [None] if "keyword" in choice else []
                assert choice["default"] in choice["options"] + empty


@pytest.mark.parametrize(
    ("name", "field", "fake"),
    [("Button", "button", Button), ("Trigger", "trigger", Side), ("Joystick", "joystick", Side)],
)
def test_controller_names_match_library(name: str, field: str, fake: type[IntEnum]) -> None:
    enum = library_class("controller", name)
    names = [
        t.id
        for n in enum.body
        if isinstance(n, ast.Assign)
        for t in n.targets
        if isinstance(t, ast.Name)
    ]
    # Modules checks take four of the buttons, as text.
    blocks = [b for b in BLOCKS if b["category"] != "modules"]
    choices = [b["inputs"][field] for b in blocks if field in b["inputs"]]
    assert choices
    for choice in choices:
        code = list(choice.get("python", {}).values()) or choice["options"]
        assert code == names == [member.name for member in fake]


@pytest.mark.parametrize(
    ("fake", "module", "name"),
    [
        (Controller, "controller", "Controller"),
        (Display, "display", "Display"),
        (Drive, "drive", "Drive"),
        (Led, "led", "Led"),
        (Telemetry, "telemetry", "Telemetry"),
        (Camera, "camera", "Camera"),
        (Lidar, "lidar", "Lidar"),
        (Nav, "nav", "Nav"),
        (Physics, "physics", "Physics"),
        (Slam, "slam", "Slam"),
        (Vision, "vision", "Vision"),
        (FakeCar, "racecar_core", "Racecar"),
    ],
)
def test_fake_car_matches_library(fake: type, module: str, name: str) -> None:
    own = {"frames", "steps", "turn_off"}
    for method, function in vars(fake).items():
        if (
            callable(function)
            and not isinstance(function, type)
            and method[0] != "_"
            and method not in own
        ):
            code = function.__code__
            assert list(code.co_varnames[: code.co_argcount]) == parameters(module, name, method)


def test_left_out_arguments_match_library() -> None:
    """Python without these arguments becomes a block that has them."""
    functions = {n.name: n for n in library_tree("racecar_utils").body if hasattr(n, "name")}
    for block in BLOCKS:
        for entry in block.get("also", []):
            if isinstance(entry, str):
                continue
            function = functions[block["api"][0].split(".")[1]]
            assert isinstance(function, ast.FunctionDef)
            names = [arg.arg for arg in function.args.args][-len(function.args.defaults) :]
            defaults = dict(zip(names, map(ast.unparse, function.args.defaults)))
            for name, value in entry["inputs"].items():
                code = block["inputs"][name].get("python", {}).get(value, value)
                expected = f"ColorBGR.{code}.value" if name == "color" else str(code)
                assert defaults[name] == expected


def test_every_block_is_in_a_case() -> None:
    text = "".join(path.read_text(encoding="utf-8") for path in CASES.rglob("*.blocks.json"))
    used = set(re.findall(r'"block": "([^"]+)"', text))
    assert used == {block["id"] for block in BLOCKS if block["kind"] != "event"}


def test_cases_are_canonical_json() -> None:
    for path in CASES.rglob("*.blocks.json"):
        text = path.read_text(encoding="utf-8")
        assert text == json.dumps(json.loads(text), indent=2) + "\n"
