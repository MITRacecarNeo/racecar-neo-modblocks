"""The test editor in a browser: files, building, problems, and accessibility."""

import json
from pathlib import Path

import cv2
import pytest
from export_pictures import save_picture
from fake_car import Button, load
from modblocks import CASES, ROOT, convert
from playwright.sync_api import Browser, Locator, Page, expect

from editor.actions import (
    PATH,
    add_below,
    block,
    box,
    drag,
    export,
    open_file,
    problems,
    python,
    save,
    set_field,
    settle,
)

VALID = sorted((CASES / "valid").glob("*.blocks.json"))
EMPTY = sorted((CASES / "empty_slots").glob("*.blocks.json"))
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text(encoding="utf-8")


@pytest.mark.parametrize("path", VALID + EMPTY, ids=lambda p: p.name)
def test_shared_case_round_trip(page: Page, path: Path, tmp_path: Path) -> None:
    source = json.loads(path.read_text(encoding="utf-8"))
    expected = path.with_name(path.name.replace(".blocks.json", ".py")).read_text(encoding="utf-8")
    open_file(page, path)
    assert python(page) == expected
    assert bool(problems(page)) == (path in EMPTY)
    assert page.get_by_role("button", name="Export Python").is_enabled() == (path in VALID)

    first = save(page, tmp_path / "again.blocks.json")
    assert {**first, "layout": None} == {**source, "layout": None}
    for name, position in source.get("layout", {}).items():
        assert first["layout"][name] == position

    open_file(page, tmp_path / "again.blocks.json")
    assert save(page, tmp_path / "third.blocks.json") == first


def test_lab_d_by_mouse(page: Page, tmp_path: Path) -> None:
    drag(page, "Events", "event.function", 800, 150)
    define = block(page, "event.function")
    set_field(page, define, "drive_zigzag")
    last = add_below(page, "Driving", "steps.clear", define)
    for time, speed, angle in [("1.5", "0.5", "0"), ("1", "0.5", "1"), ("1", "0.5", "-1")]:
        last = add_below(page, "Driving", "steps.add", last)
        for i, value in enumerate((time, speed, angle)):
            set_field(page, last, value, i)

    when = add_below(page, "Logic", "logic.if", block(page, "event.update"))
    slot = box(when.locator("> .blocklyOutlinePath"))
    drag(page, "Gamepad", "controller.was_pressed", slot["x"], slot["y"])
    path = box(when.locator(PATH))
    drag(page, "Logic", "functions.run", path["x"] + 14, path["y"] + 34)
    set_field(page, block(page, "functions.run"), "drive_zigzag")
    add_below(page, "Driving", "steps.follow", when)

    assert problems(page) == []
    save(page, tmp_path / "zigzag.blocks.json")
    source = export(page)

    page.reload()
    open_file(page, tmp_path / "zigzag.blocks.json")
    assert export(page) == source

    car, _ = load(source)
    car.frames(300, press=Button.A)
    assert [step[1:] for step in car.steps()] == [(0.5, 0), (0.5, 1), (0.5, -1), (0, 0)]


def test_keyboard_only(page: Page) -> None:
    def press(*keys: str) -> None:
        for key in keys:
            page.keyboard.press(key)
            page.wait_for_timeout(50)

    page.locator("#export").focus()
    # The group headings in the toolbox are stops too.
    press("Tab", "ArrowDown", "ArrowRight", "ArrowDown", "Enter", "ArrowDown", "Enter")
    assert "def start():\n    rc.drive.stop()\n" in python(page)
    press("t", "ArrowRight", *["ArrowDown"] * 6, "Enter", "Enter")
    assert "    rc.drive.stop()\n    add_step(1, 0.5, 0)\n" in python(page)
    press("ArrowRight", "Enter")
    page.keyboard.type("2")
    press("Enter")
    assert "add_step(2, 0.5, 0)" in python(page)
    press("Control+z")
    assert "add_step(1, 0.5, 0)" in python(page)


def test_choices_become_code(page: Page) -> None:
    show = add_below(page, "Text", "text.print", block(page, "event.update"))
    slot = box(show.locator(".literal\\.text"))
    drag(page, "Sensors", "physics.acceleration", slot["x"], slot["y"])
    assert "    print(rc.physics.get_linear_acceleration()[0])\n" in python(page)


def test_found_starts_empty(page: Page) -> None:
    show = add_below(page, "Text", "text.print", block(page, "event.start"))
    slot = box(show.locator(".literal\\.text"))
    drag(page, "Images", "images.found", slot["x"], slot["y"])
    assert "    print(_____ is not None)\n" in python(page)
    assert len(problems(page)) == 1


def test_new_block_has_a_list_and_a_color(page: Page) -> None:
    last = add_below(page, "Display", "telemetry.declare", block(page, "event.start"))
    last = add_below(page, "Display", "telemetry.record", last)
    add_below(page, "Display", "leds.set_all", last)
    assert problems(page) == []
    source = python(page)
    assert '    rc.telemetry.declare_variables("speed", "angle")\n' in source
    assert "    rc.telemetry.record(0, 0)\n" in source
    assert "    rc.led.set_color((255, 0, 0))\n" in source


def test_statement_in_events_goes_under_another_block(page: Page) -> None:
    add_below(page, "Events", "event.set_slow_time", block(page, "event.start"))
    assert problems(page) == []
    assert "def start():\n    rc.set_update_slow_time(1)\n" in python(page)


def test_code_at_the_top(page: Page) -> None:
    drag(page, "Text", "editor.python", 800, 150)
    assert problems(page) == ["Python code at the top: Enter code."]
    block(page, "editor.python").locator(".blocklyEditableField").first.click()
    page.locator(".blocklyHtmlTextAreaInput").fill("import math\nSIZE = math.pi")
    page.keyboard.press("Control+Enter")
    page.keyboard.press("Escape")
    assert problems(page) == []
    assert python(page).startswith("import math\nSIZE = math.pi\n\nimport racecar_core\n")


def test_list_size(page: Page) -> None:
    show = add_below(page, "Text", "text.print", block(page, "event.start"))
    slot = box(show.locator(".literal\\.text"))
    drag(page, "Lists", "literal.list", slot["x"], slot["y"], index=1)
    assert "    print([0, 0, 0])\n" in python(page)
    values = block(page, "literal.list")
    set_field(page, values, "5", 1)
    assert "    print([0, 5, 0])\n" in python(page)

    def resize(size: str) -> None:
        values.locator(".blocklyDropdownField").first.click()
        page.locator(".blocklyMenuItem").get_by_text(size, exact=True).click()

    resize("2")
    assert "    print([0, 5])\n" in python(page)
    resize("4")
    assert "    print([0, 5, 0, 0])\n" in python(page)
    page.keyboard.press("Control+z")
    assert "    print([0, 5])\n" in python(page)
    page.keyboard.press("Control+z")
    assert "    print([0, 5, 0])\n" in python(page)
    page.keyboard.press("Control+Shift+z")
    assert "    print([0, 5])\n" in python(page)
    assert problems(page) == []


def press(page: Page, owner: Locator, name: str, index: int = 0) -> None:
    owner.locator(f'> [aria-label="{name}"]').nth(index).click()
    settle(page)


def test_branches(page: Page, tmp_path: Path) -> None:
    open_file(page, CASES / "valid" / "states.blocks.json")
    before = python(page)
    states = block(page, "logic.if+else", 0)
    press(page, states, "Remove else if")
    after = python(page)
    assert 'elif state == "left":' not in after
    assert 'elif state == "right":\n        rc.drive.set_speed_angle(0.5, 1)\n    else:' in after
    assert [text.split(": ")[1] for text in problems(page)] == [
        "Connect this block to a stack."
    ] * 2
    page.keyboard.press("Control+z")
    assert python(page) == before
    assert problems(page) == []
    page.keyboard.press("Control+Shift+z")
    assert python(page) == after


def test_added_branch(page: Page, tmp_path: Path) -> None:
    states = add_below(page, "Logic", "logic.if", block(page, "event.update"))
    press(page, states, "Add else if")
    press(page, states, "Add else if")
    assert python(page).count("    elif _____:\n        pass\n") == 2
    found = problems(page)
    assert found == ["if: Fill in this empty slot."] * 3
    page.keyboard.press("Control+z")
    assert python(page).count("elif") == 1
    saved = save(page, tmp_path / "one.blocks.json")
    empty = {"block": "logic.if", "inputs": {"condition": None}, "bodies": {"do": []}}
    chain = {**empty, "bodies": {"do": [], "else": [empty]}}
    assert saved["program"]["update"] == [chain]


def test_branch_by_keyboard(page: Page) -> None:
    add_below(page, "Logic", "logic.if", block(page, "event.update"))
    for _ in range(4):
        if page.evaluate("document.activeElement.ariaLabel") == "Add else if":
            break
        page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")
    assert python(page).count("elif") == 1


def test_new_block_with_a_branch(page: Page) -> None:
    path = box(block(page, "event.update").locator(PATH))
    drag(page, "Logic", "logic.if+else", path["x"], path["y"] + path["height"] - 4, index=1)
    text = "    if _____:\n        pass\n    elif _____:\n        pass\n    else:\n        pass\n"
    assert text in python(page)


def test_problem_in_a_list_names_its_block(page: Page, tmp_path: Path) -> None:
    source = json.loads((CASES / "valid" / "minimal.blocks.json").read_text(encoding="utf-8"))
    compare = {"block": "logic.compare", "inputs": {"a": None, "operator": "<", "b": 1}}
    source["program"]["start"] = [{"block": "text.print", "inputs": {"text": [compare, None]}}]
    path = tmp_path / "list.blocks.json"
    path.write_text(json.dumps(source), encoding="utf-8")
    open_file(page, path)
    found = problems(page)
    assert len(found) == 2 and all("Fill in this empty slot." in line for line in found)
    assert found[0].split(":")[0] != "value"


def test_problem_is_listed_and_marked(page: Page) -> None:
    step = add_below(page, "Driving", "steps.add", block(page, "event.start"))
    set_field(page, step, "2", 1)
    assert problems(page) == ["add drive step: Enter a number from -1 to 1."]
    expect(page.locator("#status")).to_contain_text("1 problem")
    expect(page.get_by_role("button", name="Export Python")).to_be_disabled()
    expect(step.locator("> .blocklyWarningIcon")).to_be_visible()
    set_field(page, step, "1", 1)
    assert problems(page) == []
    expect(page.locator(".blocklyWarningIcon")).to_have_count(0)


def test_loose_block_is_a_problem(page: Page) -> None:
    drag(page, "Driving", "drive.stop", 800, 500)
    assert problems(page) == ["stop: Connect this block to a stack."]
    page.keyboard.press("Control+z")
    assert problems(page) == []


@pytest.mark.parametrize("text", ["{", "[]", '{"format": "scratch"}'])
def test_bad_file_changes_nothing(page: Page, tmp_path: Path, text: str) -> None:
    add_below(page, "Driving", "drive.stop", block(page, "event.start"))
    before = python(page)
    bad = tmp_path / "bad.blocks.json"
    bad.write_text(text, encoding="utf-8")
    page.set_input_files("#file", str(bad))
    expect(page.locator("#status")).to_contain_text("bad.blocks.json")
    assert python(page) == before


PYTHON = sorted((CASES / "valid").glob("*.py")) + sorted((CASES / "handwritten").glob("*.py"))


@pytest.mark.parametrize("path", PYTHON, ids=lambda p: p.name)
def test_python_file_opens_as_blocks(page: Page, path: Path, tmp_path: Path) -> None:
    """The editor gives the same program and the same list as the converter."""
    result = convert(str(path))
    lines = result.stderr.decode().splitlines()
    open_file(page, path)
    program = save(page, tmp_path / "saved.blocks.json")
    program.pop("layout")
    assert program == json.loads(result.stdout)
    assert problems(page) == []
    assert page.locator("#kept-code li").all_inner_texts() == lines[1:]
    assert page.locator("#kept").is_visible() == bool(lines)
    again = convert(str(tmp_path / "saved.blocks.json"))
    assert export(page) == again.stdout.decode()


OVERLAPS = """() => {
  const canvas = document.querySelector("#workspace .blocklyBlockCanvas");
  const stacks = [...canvas.children].map((block) => block.getBoundingClientRect());
  return stacks.filter((a, i) => stacks.some((b, j) => i < j &&
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
}"""


@pytest.mark.parametrize("path", PYTHON, ids=lambda p: p.name)
def test_opened_stacks_do_not_overlap(page: Page, path: Path) -> None:
    open_file(page, path)
    settle(page)
    assert page.evaluate(OVERLAPS) == 0


def test_kept_code_goes_to_its_block(page: Page, tmp_path: Path) -> None:
    source = (CASES / "valid" / "minimal.py").read_text(encoding="utf-8")
    path = tmp_path / "small.py"
    source = source.replace("def start", "count = 0\nprint(count)\n\n\ndef start")
    path.write_text(source.replace("    pass\n\n\nif", "    count = 1\n    x = [2 // 3]\n\n\nif"))
    open_file(page, path)
    items = page.locator("#kept-code li")
    expected = ["line 6: count = 0", "line 7: print(count)", "line 16: 2 // 3"]
    assert items.all_inner_texts() == expected
    assert page.locator("#advice li").all_inner_texts() == []

    items.last.get_by_role("button").click()
    expect(page.locator(".blocklyActiveFocus")).to_have_count(1)
    page.keyboard.press("Delete")
    settle(page)
    assert items.all_inner_texts() == expected[:2]
    page.keyboard.press("Control+z")
    settle(page)
    assert items.all_inner_texts() == expected

    open_file(page, CASES / "valid" / "minimal.blocks.json")
    expect(page.locator("#kept")).to_be_hidden()


def test_advice_for_a_missing_global_line(page: Page, tmp_path: Path) -> None:
    source = (CASES / "valid" / "minimal.py").read_text(encoding="utf-8")
    path = tmp_path / "advice.py"
    source = source.replace("def start", "count = 0\n\n\ndef start")
    path.write_text(source.replace("    pass\n\n\nif", "    count = 1\n\n\nif"))
    open_file(page, path)
    advice = 'line 14: Add "global count" to this function, or rename "count".'
    assert page.locator("#advice li").all_inner_texts() == [advice]
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="New").click()
    expect(page.locator("#kept")).to_be_hidden()


def test_bad_python_file_changes_nothing(page: Page, tmp_path: Path) -> None:
    add_below(page, "Driving", "drive.stop", block(page, "event.start"))
    before = python(page)
    bad = tmp_path / "bad.py"
    bad.write_text("import racecar_core\nif True\n")
    page.set_input_files("#file", str(bad))
    expect(page.locator("#status")).to_contain_text("bad.py, line 2: This is not valid Python.")
    assert python(page) == before


def test_picture_has_every_block_and_changes_nothing(
    browser: Browser, address: str, tmp_path: Path
) -> None:
    program = CASES / "valid" / "labs.blocks.json"
    for scheme in ("light", "dark"):
        page = browser.new_page(viewport={"width": 700, "height": 500}, color_scheme=scheme)
        page.goto(address)
        assert save_picture(page, program, tmp_path / f"{scheme}.png") == ""
        assert page.get_by_role("button", name="Export picture").is_enabled()
        before = json.loads(program.read_text(encoding="utf-8"))
        assert {**save(page, tmp_path / "after.json"), "layout": None} == {**before, "layout": None}
        page.close()
    assert (tmp_path / "light.png").read_bytes() == (tmp_path / "dark.png").read_bytes()

    image = cv2.imread(str(tmp_path / "light.png"))
    drawn = (image != 255).any(axis=2)
    rows, columns = drawn.any(axis=1).nonzero()[0], drawn.any(axis=0).nonzero()[0]
    height, width = drawn.shape
    # The same margin on every side: no block is cut off.
    margins = [rows[0], columns[0], height - 1 - rows[-1], width - 1 - columns[-1]]
    assert min(margins) > 40 and max(margins) - min(margins) < 40


def test_picture_of_a_bad_file(page: Page, tmp_path: Path) -> None:
    program = tmp_path / "bad.blocks.json"
    program.write_text("{", encoding="utf-8")
    message = save_picture(page, program, tmp_path / "bad.png")
    assert message == "bad.blocks.json: This is not a RACECAR Neo block program."
    assert not (tmp_path / "bad.png").exists()


def test_failed_picture_gives_a_message(browser: Browser, address: str) -> None:
    page = browser.new_page()
    page.goto(address)
    page.evaluate("() => { window.fetch = () => Promise.reject(new Error('offline')); }")
    page.get_by_role("button", name="Export picture").click()
    expect(page.locator("#status")).to_contain_text("The picture was not saved. Try again.")
    expect(page.get_by_role("button", name="Export picture")).to_be_enabled()
    page.close()


def test_new_asks_before_clearing(page: Page) -> None:
    add_below(page, "Driving", "drive.stop", block(page, "event.start"))
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.get_by_role("button", name="New").click()
    assert "rc.drive.stop()" in python(page)
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="New").click()
    assert "rc.drive.stop()" not in python(page)


@pytest.mark.parametrize(
    "case",
    [
        "valid/lab_d.blocks.json",
        "valid/sensors.blocks.json",
        "valid/operations.blocks.json",
        "valid/images.blocks.json",
        "valid/show.blocks.json",
        "valid/states.blocks.json",
        "empty_slots/lab_blank.blocks.json",
        "handwritten/kept_code.py",
    ],
)
@pytest.mark.parametrize("scheme", ["light", "dark"])
def test_accessibility(browser: Browser, address: str, scheme: str, case: str) -> None:
    page = browser.new_page(color_scheme="dark" if scheme == "dark" else "light")
    page.goto(address)
    open_file(page, CASES / case)
    page.evaluate(AXE)
    tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
    result = page.evaluate("tags => axe.run({ runOnly: { type: 'tag', values: tags } })", tags)
    page.close()
    found = {v["id"]: [n["html"][:200] for n in v["nodes"]] for v in result["violations"]}
    assert found == {}


BLOCK_TEXT_CONTRAST = """() => {
  const level = (color) => {
    const [r, g, b] = color.match(/[0-9.]+/g).slice(0, 3).map((part) => {
      const c = part / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const texts = document.querySelectorAll(".blocklyBlockCanvas text.blocklyText");
  return [...texts].filter((text) => text.textContent.trim()).map((text) => {
    const rect = text.closest(".blocklyField")?.querySelector(":scope > rect");
    const path = text.closest(".blocklyBlock").querySelector(":scope > path");
    // A dropdown's own shape is transparent, so its block is behind the text.
    const clear = !rect || getComputedStyle(rect).fill === "rgba(0, 0, 0, 0)";
    const fills = [text, clear ? path : rect].map((e) => getComputedStyle(e).fill);
    const [low, high] = fills.map(level).sort((a, b) => a - b);
    return [text.textContent, (high + 0.05) / (low + 0.05)];
  });
}"""


@pytest.mark.parametrize("scheme", ["light", "dark"])
def test_block_text_contrast(browser: Browser, address: str, scheme: str) -> None:
    """axe-core skips SVG text, so measure each text against the shape behind it."""
    page = browser.new_page(color_scheme="dark" if scheme == "dark" else "light")
    page.goto(address)
    for path in VALID:
        open_file(page, path)
        found = page.evaluate(BLOCK_TEXT_CONTRAST)
        assert [entry for entry in found if entry[1] < 4.5] == []
        assert found or path.name == "minimal.blocks.json"
    page.reload()
    for category in page.locator(".blocklyToolboxCategory").all():
        category.click()
        settle(page)
        found = page.evaluate(BLOCK_TEXT_CONTRAST)
        assert [entry for entry in found if entry[1] < 4.5] == []
        assert len(found) > 1
    page.close()
