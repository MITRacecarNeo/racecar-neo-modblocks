"""Block definitions: complete, consistent, and matched to the pinned library."""

import ast
import json
import re
from typing import Any

import pytest
from fake_car import Button, Controller, Drive, FakeCar
from modblocks import CASES, DEFINITIONS, LIBRARY, load_blocks, load_helpers

BLOCKS = load_blocks()
HELPERS = load_helpers()
CATEGORIES = json.loads((DEFINITIONS / "categories.json").read_text(encoding="utf-8"))
KINDS = {"event", "statement", "container", "value"}


def library_class(module: str, name: str) -> ast.ClassDef:
    path = LIBRARY / f"{module}.py"
    assert path.exists(), "Run: python scripts/fetch_library.py"
    tree = ast.parse(path.read_text(encoding="utf-8"))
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
    assert set(re.findall(r"\{(\w+)\}", block["label"])) == set(block["inputs"])
    assert set(block.get("helpers", [])) <= {helper["name"] for helper in HELPERS}


@pytest.mark.parametrize("helper", HELPERS, ids=lambda h: h["name"])
def test_helper(helper: dict[str, Any]) -> None:
    ast.parse("\n".join(helper["python"]))
    assert set(helper["requires"]) <= {other["name"] for other in HELPERS}


@pytest.mark.parametrize("api", sorted({b["api"] for b in BLOCKS if "api" in b}))
def test_library_has_call(api: str) -> None:
    parameters(*api.split("."))


def test_rc_calls_are_declared() -> None:
    declared = {block.get("api", "").rsplit(".", 1)[-1] for block in BLOCKS}
    for block in BLOCKS:
        for method in re.findall(r"rc\.\w+\.(\w+)\(", block.get("python", "")):
            assert method in declared


def test_buttons_match_library() -> None:
    enum = library_class("controller", "Button")
    names = [
        t.id
        for n in enum.body
        if isinstance(n, ast.Assign)
        for t in n.targets
        if isinstance(t, ast.Name)
    ]
    options = next(b for b in BLOCKS if b["id"] == "controller.was_pressed")["inputs"]["button"]
    assert options["options"] == names == [button.name for button in Button]


@pytest.mark.parametrize(
    ("fake", "module", "name"),
    [
        (Controller, "controller", "Controller"),
        (Drive, "drive", "Drive"),
        (FakeCar, "racecar_core", "Racecar"),
    ],
)
def test_fake_car_matches_library(fake: type, module: str, name: str) -> None:
    own = {"frames", "steps"}
    for method, function in vars(fake).items():
        if (
            callable(function)
            and not isinstance(function, type)
            and method[0] != "_"
            and method not in own
        ):
            code = function.__code__
            assert list(code.co_varnames[: code.co_argcount]) == parameters(module, name, method)


def test_every_block_is_in_a_case() -> None:
    text = "".join(path.read_text(encoding="utf-8") for path in CASES.rglob("*.blocks.json"))
    used = set(re.findall(r'"block": "([^"]+)"', text))
    assert used == {block["id"] for block in BLOCKS if block["kind"] != "event"}


def test_cases_are_canonical_json() -> None:
    for path in CASES.rglob("*.blocks.json"):
        text = path.read_text(encoding="utf-8")
        assert text == json.dumps(json.loads(text), indent=2) + "\n"
