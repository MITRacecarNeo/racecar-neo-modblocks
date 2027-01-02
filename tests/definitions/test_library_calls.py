"""Every block's Python calls the pinned library, with arguments that both of its versions take."""

import ast
import builtins
import inspect
import re
from collections.abc import Iterator
from typing import Any, Optional

import pytest
from modblocks import LIBRARY, ROOT, load_blocks, load_helpers

BLOCKS = load_blocks()
HELPERS = {helper["name"]: helper for helper in load_helpers()}
# The simulator and the car each have their own version of the library's classes.
VERSIONS = {"sim": "simulation", "real": "real"}
STANDARD = (ROOT / "docs" / "block-standard.md").read_text(encoding="utf-8")


def tree(path: str) -> ast.Module:
    return ast.parse((LIBRARY / path).read_text(encoding="utf-8"))


def find(nodes: list[ast.stmt], name: str) -> Optional[ast.stmt]:
    return next((n for n in nodes if getattr(n, "name", None) == name), None)


def parts() -> dict[str, tuple[str, str]]:
    """Module and class of each part of rc, such as ("drive", "Drive") for rc.drive."""
    racecar = find(tree("racecar_core.py").body, "Racecar")
    assert isinstance(racecar, ast.ClassDef)
    result = {}
    for node in ast.walk(racecar):
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Attribute):
            module, name = ast.unparse(node.annotation).split(".")
            result[node.target.attr] = (module, name)
    return result


PARTS = parts()


def signature(function: ast.FunctionDef) -> inspect.Signature:
    kind = inspect.Parameter
    given = function.args
    first_default = len(given.args) - len(given.defaults)
    result = [
        kind(
            arg.arg, kind.POSITIONAL_OR_KEYWORD, default=None if i >= first_default else kind.empty
        )
        for i, arg in enumerate(given.args)
    ]
    if given.vararg:
        result.append(kind(given.vararg.arg, kind.VAR_POSITIONAL))
    assert not (given.posonlyargs or given.kwonlyargs or given.kwarg)
    return inspect.Signature(result)


def method(path: str, name: str, function: str) -> Optional[ast.FunctionDef]:
    owner = find(tree(path).body, name)
    assert isinstance(owner, ast.ClassDef), f"{path} has no class {name}"
    result = find(owner.body, function)
    return result if isinstance(result, ast.FunctionDef) else None


def sample(slot: dict[str, Any]) -> str:
    """Python that fits an input."""
    if slot["type"] == "choice":
        option = slot["options"][0]
        return str(slot.get("python", {}).get(option, option))
    if slot.get("pair"):
        return "x[0], x[1]"
    return "x"


def code(block: dict[str, Any]) -> str:
    """The Python of a block with every input filled, and its support code."""
    if block["id"] == "python.comment":
        return ""
    lines = [body["python"] + " pass" for body in block.get("bodies", [])]
    if "python" in block:
        lines = [block["python"] + (" pass" if block["python"].endswith(":") else "")]
    lines = [line for line in lines if not line.startswith("else")]
    names = [name for name in block.get("helpers", [])]
    for name in names:
        names += [other for other in HELPERS[name]["requires"] if other not in names]
    lines += ["\n".join(HELPERS[name]["python"]) for name in names]
    return re.sub(r"\{(\w+)\}", lambda m: sample(block["inputs"][m[1]]), "\n".join(lines))


def library_calls(source: str) -> Iterator[tuple[str, ast.Call]]:
    """Calls on rc, rc_utils, and modules, with the library's name for each."""
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.Call):
            continue
        root, *names = ast.unparse(node.func).split(".")
        if root == "rc_utils":
            yield f"racecar_utils.{names[0]}", node
        elif root == "modules":
            yield f"racecar_modules.{names[0]}", node
        elif root == "rc" and len(names) == 1:
            yield f"racecar_core.Racecar.{names[0]}", node
        elif root == "rc":
            module, name = PARTS[names[0]]
            yield f"{module}.{name}.{names[1]}", node


@pytest.mark.parametrize("block", BLOCKS, ids=lambda b: b["id"])
def test_calls_fit_both_library_versions(block: dict[str, Any]) -> None:
    for api, call in library_calls(code(block)):
        assert api in block["api"], "Name the library function in api"
        module, *names = api.split(".")
        if len(names) == 1:
            function = find(tree(f"{module}.py").body, names[0])
            functions = [function]
        else:
            base = method(f"{module}.py", *names)
            functions = [base]
            for side, folder in VERSIONS.items():
                path = f"{folder}/{module}_{side}.py"
                functions.append(method(path, names[0] + side.capitalize(), names[1]) or base)
        for function in functions:
            assert isinstance(function, ast.FunctionDef), f"The library has no {api}"
            owner = [] if len(names) == 1 else [None]
            keywords = {word.arg: None for word in call.keywords if word.arg}
            signature(function).bind(*owner, *call.args, **keywords)


@pytest.mark.parametrize("block", BLOCKS, ids=lambda b: b["id"])
def test_api_is_used(block: dict[str, Any]) -> None:
    """Each name in api is in the code. A choice can pick between two."""
    text = " ".join([code(block), *(str(slot) for slot in block["inputs"].values())])
    for api in block.get("api", []):
        assert re.search(rf"\b{api.rsplit('.', 1)[-1]}\b", text)


@pytest.mark.parametrize(
    "block", [b for b in BLOCKS if not b.get("api")], ids=lambda b: str(b["id"])
)
def test_block_without_a_library_function_is_plain_python(block: dict[str, Any]) -> None:
    nodes = list(ast.walk(ast.parse(code(block))))
    own = {n.id for n in nodes if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
    own |= {n.arg for n in nodes if isinstance(n, ast.arg)}
    own |= {n.name for n in nodes if isinstance(n, ast.FunctionDef)}
    names = {n.id for n in nodes if isinstance(n, ast.Name)}
    assert names <= {"x", *own, *dir(builtins)}

    detection = method("vision.py", "Detection", "__init__")
    assert detection
    fields = {n.attr for n in ast.walk(detection) if isinstance(n, ast.Attribute)}
    used = {n.attr for n in nodes if isinstance(n, ast.Attribute)}
    assert used <= {*fields, *dir(list), *dir(str)}


def test_opencv_only_prepares_library_arguments() -> None:
    with_opencv = {block["id"] for block in BLOCKS if "cv." in code(block)}
    assert with_opencv == {"matrix.from_image", "markers.find"}


def test_car_only_blocks_match_the_simulator() -> None:
    """The simulator's version of a car-only function warns, or gives a fixed value."""
    car_only = {"physics.Physics.get_rc_channels"}
    for module, name in PARTS.values():
        owner = find(tree(f"simulation/{module}_sim.py").body, f"{name}Sim")
        assert isinstance(owner, ast.ClassDef)
        for function in owner.body:
            if isinstance(function, ast.FunctionDef) and "self.__warn()" in ast.unparse(function):
                car_only.add(f"{module}.{name}.{function.name}")
    car_only |= {
        f"racecar_modules.{name}"
        for name in (
            "at_waypoint",
            "capture_image",
            "localization_found",
            "localization_lost",
            "object_lost",
            "record",
            "stop_recording",
            "waypoint_unreachable",
            "waypoints_finished",
        )
    }
    for function in tree("racecar_modules.py").body:
        if isinstance(function, ast.FunctionDef):
            if "The simulator has no" in (ast.get_docstring(function) or ""):
                car_only.add(f"racecar_modules.{function.name}")
    for block in BLOCKS:
        called = {api for api, _ in library_calls(code(block))}
        if called:
            assert (block["support"] == ["car"]) == bool(called & car_only), block["id"]


def test_standard_names_every_library_function() -> None:
    for api in {api for block in BLOCKS for api in block.get("api", [])}:
        assert f"`{api.split('.', 1)[1]}`" in STANDARD
