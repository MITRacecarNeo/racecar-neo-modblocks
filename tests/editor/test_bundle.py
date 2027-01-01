"""The bundle in a page of another app, served under a prefix and without internet."""

import functools
import json
import re
import shutil
import threading
import time
from collections.abc import Iterator
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from export_pictures import Handler
from modblocks import CASES, ROOT
from playwright.sync_api import Browser, Page, Request, Route

from editor.actions import add_below, block, box, drag, set_field, settle

BUNDLE = ROOT / "build" / "bundle"
PINS = json.loads((ROOT / "config" / "pins.json").read_text(encoding="utf-8"))
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
SAVED = sorted((CASES / "valid").glob("*.blocks.json"))
EMPTY = sorted((CASES / "empty_slots").glob("*.blocks.json"))
HOST = """<!doctype html>
<html lang="en">
<title>Host</title>
<link rel="stylesheet" href="modblocks/editor.css">
<style>.view { width: 700px; height: 700px; float: left; } button { padding: 40px; }</style>
<div id="first" class="view"></div>
<div id="second" class="view"></div>
<script type="module">window.modblocks = await import("./modblocks/MODULE.js");</script>
"""


@pytest.fixture(scope="module")
def host(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    folder = tmp_path_factory.mktemp("host")
    app = folder / "apps" / "blocks"
    shutil.copytree(BUNDLE, app / "modblocks")
    for module in ("editor", "converter"):
        (app / f"{module}.html").write_text(HOST.replace("MODULE", module), encoding="utf-8")
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Handler, directory=str(folder))
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/apps/blocks/"
    server.shutdown()


@pytest.fixture
def requests() -> list[str]:
    return []


@pytest.fixture
def page(browser: Browser, host: str, requests: list[str]) -> Iterator[Page]:
    """A page that fails the test on an error, a missing file, or a request to another address."""
    page = browser.new_page(viewport={"width": 1500, "height": 800})
    page.set_default_timeout(5000)
    errors: list[str] = []

    def check(request: Request) -> None:
        requests.append(request.url)
        if not request.url.startswith((host, "data:", "blob:")):
            errors.append(f"outside: {request.url}")

    page.on("request", check)
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.route("**/favicon.ico", lambda route: route.fulfill(status=204))
    yield page
    page.close()
    assert errors == []


def open_host(page: Page, host: str, module: str = "editor") -> None:
    page.goto(f"{host}{module}.html")
    page.wait_for_function("() => window.modblocks")


def create(page: Page, name: str = "first", options: str = "") -> None:
    page.evaluate(
        f"""() => {{
        window.changes = window.changes ?? [];
        window.{name} = modblocks.createEditor(document.getElementById("{name}"), {{
          onChange: (state) => changes.push(state), {options}
        }});
      }}"""
    )
    settle(page)


def read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def expected(path: Path) -> str:
    return path.with_name(path.name.replace(".blocks.json", ".py")).read_text(encoding="utf-8")


def test_files() -> None:
    assert read(BUNDLE / "modblocks.json") == {
        "version": VERSION,
        "library": PINS["library"]["tag"],
    }
    licenses = (BUNDLE / "LICENSES.txt").read_text(encoding="utf-8")
    for name in ("racecar-neo-modblocks", "blockly", "@lezer/python", "@fontsource/barlow"):
        assert re.search(rf"^{name} \d", licenses, re.MULTILINE)
    for path in BUNDLE.glob("*.js"):
        # Blockly holds its website as a default; the editor replaces it.
        for url in re.findall(r'(?:from|import\()\s*["\'](.*?)["\']', path.read_text("utf-8")):
            assert not url.startswith(("/", "http"))


def test_converter_without_the_editor(page: Page, host: str, requests: list[str]) -> None:
    open_host(page, host, "converter")
    assert not any(url.endswith(("editor.js", ".woff2")) for url in requests)
    about = page.evaluate("() => [modblocks.version, modblocks.library]")
    assert about == [VERSION, PINS["library"]["tag"]]
    for path in SAVED:
        result = page.evaluate("(program) => modblocks.toPython(program)", read(path))
        assert result == {"python": expected(path), "problems": []}
        back = page.evaluate("(python) => modblocks.toBlocks(python)", expected(path))
        assert back["problems"] == []
        again = page.evaluate("(program) => modblocks.toPython(program)", back["program"])
        assert again["python"] == expected(path)


def test_converter_problems(page: Page, host: str) -> None:
    open_host(page, host, "converter")
    for program in [None, {}, *map(read, EMPTY)]:
        result = page.evaluate("(program) => modblocks.toPython(program)", program)
        assert result["python"] is None and result["problems"]
    bad = page.evaluate("() => modblocks.toBlocks('def start(:')")
    assert bad["program"] is None
    assert bad["problems"][0]["path"] == "line 1"


def test_load_and_state(page: Page, host: str) -> None:
    open_host(page, host)
    create(page)
    for path in SAVED + EMPTY:
        assert page.evaluate("(program) => first.load(program)", read(path)) == []
        state = page.evaluate("() => first.getState()")
        assert state["preview"] == expected(path)
        assert state["python"] == (expected(path) if path in SAVED else None)
        assert bool(state["problems"]) == (path in EMPTY)
        assert {**state["program"], "layout": None} == {**read(path), "layout": None}
    before = page.evaluate("() => first.getState()")
    assert page.evaluate("() => first.load({})") != []
    assert page.evaluate("() => first.loadPython('def start(:')")[0]["path"] == "line 1"
    assert page.evaluate("() => first.getState()") == before
    settle(page)
    assert page.evaluate("() => changes") == []


def test_load_python(page: Page, host: str) -> None:
    open_host(page, host)
    create(page)
    source = (CASES / "handwritten" / "kept_code.py").read_text(encoding="utf-8")
    assert page.evaluate("(python) => first.loadPython(python)", source) == []
    kept = page.evaluate("() => first.getState().kept")
    assert kept and all(entry["blockId"] for entry in kept)
    page.evaluate("() => first.clear()")
    assert page.evaluate("() => [first.getState().kept, first.hasBlocks()]") == [[], False]


def test_change_by_a_person(page: Page, host: str) -> None:
    open_host(page, host)
    create(page)
    drag(page, "Driving", "drive.stop", 400, 500)
    change = page.evaluate("() => changes.at(-1)")
    assert change["python"] is None
    assert [problem["code"] for problem in change["problems"]] == ["loose_block"]
    page.evaluate("() => first.undo()")
    settle(page)
    assert page.evaluate("() => changes.at(-1).problems") == []
    add_below(page, "Driving", "drive.set", block(page, "event.update"))
    set_field(page, block(page, "drive.set"), "0.5")
    settle(page)
    assert "rc.drive.set_speed_angle(0.5, " in page.evaluate("() => changes.at(-1).python")


LINES = {
    "states.blocks.json": {
        'state = "wait"': "editor.shared",
        'if state == "wait":': "logic.if",
        'elif state == "left":': "logic.if",
        "rc.drive.set_speed_angle(0.5, -1)": "drive.set",
        "rc.drive.set_speed_angle(0.2, 0)": "drive.set",
        "rc.go()": "",
    },
    "lab_d.blocks.json": {"def drive_zigzag():": "event.function", "def start():": ""},
    "top_setup.blocks.json": {"import math": "editor.python"},
}


@pytest.mark.parametrize("name", LINES)
def test_block_at_line(page: Page, host: str, name: str) -> None:
    open_host(page, host)
    create(page)
    page.evaluate("(program) => first.load(program)", read(CASES / "valid" / name))
    lines = [line.strip() for line in expected(CASES / "valid" / name).splitlines()]
    found = {}
    for text in LINES[name]:
        line = lines.index(text) + 1
        shown = page.evaluate("(line) => first.showBlock(first.blockAtLine(line))", line)
        settle(page)
        selected = page.locator(".blocklySelected").first
        classes = (selected.get_attribute("class") or "").split() if shown else []
        found[text] = next((kind for kind in classes if "." in kind), "").split("+")[0]
    assert found == LINES[name]


def test_shown_block_is_in_view(page: Page, host: str) -> None:
    """The start of the block must be clear of the categories, also when its stack is wide."""
    open_host(page, host)
    create(page)
    page.evaluate("() => { document.getElementById('first').style.width = '600px'; }")
    path = CASES / "valid" / "line_follow.blocks.json"
    page.evaluate("(program) => first.load(program)", read(path))
    settle(page)
    view = box(page.locator("#first"))
    left = box(page.locator("#first .blocklyToolbox"))
    hidden = {}
    for line, text in enumerate(expected(path).splitlines(), 1):
        if not page.evaluate("(line) => first.showBlock(first.blockAtLine(line))", line):
            continue
        settle(page)
        # Blockly itself scrolls to a block only when the selection changes.
        page.evaluate("(line) => first.showBlock(first.blockAtLine(line))", line)
        settle(page)
        place = box(page.locator("#first .blocklySelected > .blocklyPath").first)
        inside = left["x"] + left["width"] <= place["x"] < view["x"] + view["width"]
        if not inside or not view["y"] <= place["y"] < view["y"] + view["height"]:
            hidden[text.strip()] = (round(place["x"]), round(place["y"]))
    assert hidden == {}


def test_two_read_only_views(page: Page, host: str) -> None:
    open_host(page, host)
    programs = [CASES / "valid/states.blocks.json", CASES / "valid/lab_d.blocks.json"]
    for name, path, theme in zip(("first", "second"), programs, ("light", "dark")):
        create(page, name, f'readOnly: true, theme: "{theme}"')
        page.evaluate(f"(program) => {name}.load(program)", read(path))
    settle(page)
    assert page.locator(".blocklyToolbox").count() == 0
    colors = page.evaluate(
        """() => ["first", "second"].map((id) =>
      getComputedStyle(document.querySelector(`#${id} .blocklyMainBackground`).closest("svg"))
        .backgroundColor)"""
    )
    assert colors == ["rgb(255, 255, 255)", "rgb(47, 45, 56)"]

    clicked = 0
    for field in page.locator("#first .blocklyBlockCanvas .blocklyField").all():
        place = field.bounding_box()
        if not place or place["x"] > 600 or not 0 < place["y"] < 600:
            continue
        page.mouse.click(place["x"] + place["width"] / 2, place["y"] + place["height"] / 2)
        clicked += 1
        assert page.locator(".blocklyHtmlInput, .blocklyDropdownMenu").count() == 0
    assert clicked > 10
    page.keyboard.press("Delete")
    settle(page)
    for name, path in zip(("first", "second"), programs):
        assert page.evaluate(f"() => {name}.getState().python") == expected(path)
    assert page.evaluate("() => changes") == []


def test_theme_size_and_removal(page: Page, host: str) -> None:
    open_host(page, host)
    create(page, options='theme: "dark"')
    color = "() => getComputedStyle(document.querySelector('#first .blocklySvg')).backgroundColor"
    assert page.evaluate(color) == "rgb(47, 45, 56)"
    page.evaluate("() => first.setTheme('light')")
    assert page.evaluate(color) == "rgb(255, 255, 255)"
    page.evaluate("() => { document.getElementById('first').style.width = '500px'; }")
    settle(page)
    width = page.evaluate("() => document.querySelector('#first .blocklySvg').clientWidth")
    assert width == 500
    page.evaluate("() => first.dispose()")
    assert page.locator("#first > *").count() == 0


def test_icons_and_picture(page: Page, host: str, requests: list[str]) -> None:
    open_host(page, host)
    create(page)
    page.evaluate("(program) => first.load(program)", read(CASES / "valid/lab_d.blocks.json"))
    size = page.evaluate("async () => (await first.picture()).size")
    assert size > 10000
    assert f"{host}modblocks/media/sprites.svg" in requests


def test_slow_fonts(page: Page, host: str) -> None:
    """Text measured before the font arrives must not leave blocks with a wrong width."""
    program = read(CASES / "valid/states.blocks.json")
    widths = """() => [...document.querySelectorAll("#first .blocklyBlockCanvas .blocklyPath")]
      .map((path) => Math.round(path.getBBox().width))"""

    def measure() -> list[int]:
        open_host(page, host)
        create(page)
        page.evaluate("(program) => first.load(program)", program)
        page.evaluate("async () => { await document.fonts.ready; }")
        settle(page)
        result: list[int] = page.evaluate(widths)
        return result

    def delay(route: Route) -> None:
        time.sleep(0.5)
        route.continue_()

    page.route("**/*.woff2", delay)
    early = measure()
    page.evaluate("(program) => first.load(program)", program)
    settle(page)
    assert early == page.evaluate(widths)
