"""Settings behind the + button of a block."""

import json
from pathlib import Path

from modblocks import CASES
from playwright.sync_api import Page, Position

from .actions import (
    PATH,
    add_below,
    block,
    box,
    drag,
    open_file,
    problems,
    python,
    save,
    set_field,
    settle,
)

LINE = "modules.line_follow"
# Beside the icon of the block, where no field is.
CORNER: Position = {"x": 6, "y": 6}
MODULES = CASES / "valid" / "modules.blocks.json"


def press(page: Page, name: str, index: int = -1) -> None:
    block(page, LINE, index).locator(f'> [aria-label="{name}"]').click()
    settle(page)


def rows(page: Page, index: int = -1) -> int:
    """Number boxes that are visible in a block."""
    return block(page, LINE, index).locator('> [class~="literal.number"]:visible').count()


def test_settings_show_and_hide(page: Page) -> None:
    add_below(page, "Modules", LINE, block(page, "event.update"))
    assert rows(page) == 3
    small = box(block(page, LINE).locator(PATH))["height"]
    press(page, "More settings")
    assert rows(page) == 13
    assert box(block(page, LINE).locator(PATH))["height"] > small
    assert "modules.line_follow()\n" in python(page)
    press(page, "Reset and hide settings")
    assert rows(page) == 3
    assert box(block(page, LINE).locator(PATH))["height"] == small


def test_hidden_settings_have_their_default(page: Page) -> None:
    add_below(page, "Modules", LINE, block(page, "event.update"))
    press(page, "More settings")
    set_field(page, block(page, LINE), "100", 3)
    assert "modules.line_follow(s_low=100)\n" in python(page)
    press(page, "Reset and hide settings")
    assert "modules.line_follow()\n" in python(page)
    page.keyboard.press("Control+z")
    assert "modules.line_follow(s_low=100)\n" in python(page)
    assert rows(page) == 13
    page.keyboard.press("Control+Shift+z")
    assert "modules.line_follow()\n" in python(page)
    assert rows(page) == 3


def test_block_in_a_hidden_setting_stays_in_the_workspace(page: Page) -> None:
    add_below(page, "Modules", LINE, block(page, "event.update"))
    press(page, "More settings")
    slot = box(block(page, LINE).locator(".blocklyInputField").nth(3))
    drag(page, "Math", "math.add", slot["x"] - 8, slot["y"] - 4)
    assert "s_low=0 + 0" in python(page)
    press(page, "Reset and hide settings")
    assert "modules.line_follow()\n" in python(page)
    assert any("Connect this block to a stack." in text for text in problems(page))
    page.keyboard.press("Control+z")
    assert "s_low=0 + 0" in python(page)
    assert not any("Connect" in text for text in problems(page))


def test_changed_settings_are_visible_in_an_opened_file(page: Page, tmp_path: Path) -> None:
    open_file(page, MODULES)
    assert [rows(page, 0), rows(page, 1)] == [13, 3]
    saved = save(page, tmp_path / "again.blocks.json")
    saved.pop("layout")
    assert saved == json.loads(MODULES.read_text(encoding="utf-8"))


def test_copy_keeps_the_settings(page: Page) -> None:
    open_file(page, MODULES)
    block(page, LINE, 0).locator(PATH).click(position=CORNER)
    page.keyboard.press("Control+c")
    page.keyboard.press("Control+v")
    settle(page)
    assert sorted(rows(page, i) for i in range(3)) == [3, 13, 13]


def test_expanded_block_hides_its_settings(page: Page) -> None:
    add_below(page, "Modules", LINE, block(page, "event.update"))
    for name in ("Collapse Block", "Expand Block"):
        block(page, LINE).locator(PATH).click(button="right", position=CORNER)
        page.get_by_text(name, exact=True).click()
        settle(page)
    assert rows(page) == 3


def test_settings_by_keyboard(page: Page) -> None:
    add_below(page, "Modules", LINE, block(page, "event.update"))
    for _ in range(12):
        if page.evaluate("document.activeElement.ariaLabel") == "More settings":
            break
        page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")
    settle(page)
    assert rows(page) == 13


def test_dropped_block_keeps_the_focus(page: Page) -> None:
    """Late frames, as on a slow computer: the drop comes before Blockly moves the highlight."""
    page.add_init_script(
        "const frame = requestAnimationFrame;"
        "window.requestAnimationFrame = (run) => setTimeout(() => frame(run), 60);"
    )
    page.reload()
    add_below(page, "Modules", LINE, block(page, "event.update"))
    settle(page)
    assert "blocklyPath" in page.evaluate("document.activeElement.getAttribute('class') ?? ''")
    page.keyboard.press("Delete")
    assert "line_follow" not in python(page)


def test_begin_starts_with_state(page: Page) -> None:
    add_below(page, "Modules", "modules.begin", block(page, "event.update"))
    assert problems(page) == ['begin Modules: Set "state" in this stack first.']


def test_choices_start_with_their_default(page: Page) -> None:
    add_below(page, "Modules", "modules.manual_drive", block(page, "event.update"))
    assert "modules.manual_drive()\n" in python(page)


def test_empty_setting_is_no_problem(page: Page) -> None:
    marker = add_below(page, "Modules", "modules.marker_follow", block(page, "event.update"))
    assert 'modules.marker_follow(marker_type="5x5")\n' in python(page)
    assert problems(page) == ['Marker Follow: Put "begin Modules" first in "on update".']
    slot = box(marker.locator(PATH))
    drag(page, "Math", "literal.number", slot["x"] + slot["width"] - 50, slot["y"] + 8)
    assert 'modules.marker_follow(marker_type="5x5", marker_id=0)\n' in python(page)


def test_empty_choice_and_value_behind_the_button(page: Page) -> None:
    kind = "modules.marker_lost"
    add_below(page, "Logic", "logic.if", block(page, "event.update"))
    slot = box(block(page, "logic.if").locator(PATH))
    drag(page, "Modules", kind, slot["x"] + 50, slot["y"] + 6)
    assert "if modules.marker_lost(1):\n" in python(page)
    block(page, kind).locator('> [aria-label="More settings"]').click()
    assert "if modules.marker_lost(1):\n" in python(page)
    block(page, kind).locator("> .blocklyDropdownField").click()
    page.get_by_role("option", name="6x6").click()
    assert 'if modules.marker_lost(1, marker_type="6x6"):\n' in python(page)
    block(page, kind).locator('> [aria-label="Reset and hide settings"]').click()
    assert "if modules.marker_lost(1):\n" in python(page)


def test_map_points(page: Page, tmp_path: Path) -> None:
    add_below(page, "Modules", "modules.waypoint_follow", block(page, "event.update"))
    assert "modules.waypoint_follow([[1, 0]])\n" in python(page)
    block(page, "literal.list").locator("> .blocklyDropdownField").first.click()
    page.get_by_role("option", name="2", exact=True).click()
    assert "modules.waypoint_follow([[1, 0], [0, 0]])\n" in python(page)
    second = block(page, "nav.point")
    second.locator('> [aria-label="More settings"]').click()
    settle(page)
    set_field(page, block(page, "nav.point"), "1", 2)
    assert "modules.waypoint_follow([[1, 0], [0, 0, None, 1]])\n" in python(page)
    page.keyboard.press("Control+z")
    assert "modules.waypoint_follow([[1, 0], [0, 0]])\n" in python(page)


def test_map_points_open_and_save(page: Page, tmp_path: Path) -> None:
    path = CASES / "valid" / "map_points.blocks.json"
    open_file(page, path)
    saved = save(page, tmp_path / "again.blocks.json")
    saved.pop("layout")
    assert saved == json.loads(path.read_text(encoding="utf-8"))


def places(page: Page, kind: str) -> "list[tuple[float, float]]":
    found = page.locator(f'.blocklyWorkspace > .blocklyBlockCanvas [class~="{kind}"]:visible')
    return [(box(item)["x"], box(item)["y"]) for item in found.all()]


def test_points_are_below_each_other(page: Page) -> None:
    open_file(page, CASES / "valid" / "modules_waypoints.blocks.json")
    settle(page)
    points = places(page, "nav.point")
    assert len(points) == 3
    assert len({round(x) for x, _ in points}) == 1
    assert [y for _, y in points] == sorted({y for _, y in points})


def test_new_points_go_below_each_other(page: Page) -> None:
    add_below(page, "Modules", "modules.waypoint_follow", block(page, "event.update"))

    def size(items: str) -> None:
        block(page, "literal.list").locator("> .blocklyDropdownField").first.click()
        page.get_by_role("option", name=items, exact=True).click()
        settle(page)

    size("3")
    (x, first), (_, second), (_, third) = places(page, "nav.point")
    assert first < second < third
    page.keyboard.press("Control+z")
    settle(page)
    assert "modules.waypoint_follow([[1, 0]])\n" in python(page)
    assert len(places(page, "nav.point")) == 1
    page.keyboard.press("Control+Shift+z")
    assert "modules.waypoint_follow([[1, 0], [0, 0], [0, 0]])\n" in python(page)
    assert len({y for _, y in places(page, "nav.point")}) == 3


def test_plain_lists_stay_on_one_row(page: Page) -> None:
    drag(page, "Lists", "literal.list", 500, 300, index=1)
    numbers = places(page, "literal.number")
    assert len(numbers) == 3
    assert len({round(y) for _, y in numbers}) == 1
