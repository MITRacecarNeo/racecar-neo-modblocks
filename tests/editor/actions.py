"""Steps a person takes in the editor."""

import json
from pathlib import Path
from typing import Any

from playwright.sync_api import FloatRect, Locator, Page, expect

CANVAS = ".blocklyBlockCanvas"
FLYOUT = ".blocklyToolboxFlyout"
# A selected block has a second path that draws its highlight.
PATH = "> .blocklyPath:not(.blocklyPathSelected)"


def settle(page: Page) -> None:
    """Wait for Blockly to deliver its change events, which it queues for a later frame."""
    page.evaluate(
        "() => new Promise((done) => requestAnimationFrame(() => "
        "requestAnimationFrame(() => setTimeout(done))))"
    )


def python(page: Page) -> str:
    settle(page)
    return page.locator("#python").text_content() or ""


def problems(page: Page) -> list[str]:
    settle(page)
    return page.locator("#problems li").all_inner_texts()


def open_file(page: Page, path: Path) -> None:
    page.set_input_files("#file", str(path))
    expect(page.locator("#name")).to_have_value(path.name.split(".")[0])


def save(page: Page, target: Path) -> dict[str, Any]:
    settle(page)
    with page.expect_download() as download:
        page.get_by_role("button", name="Save").click()
    download.value.save_as(target)
    program: dict[str, Any] = json.loads(target.read_text(encoding="utf-8"))
    return program


def export(page: Page) -> str:
    settle(page)
    with page.expect_download() as download:
        page.get_by_role("button", name="Export Python").click()
    return Path(download.value.path()).read_text(encoding="utf-8")


def block(page: Page, kind: str, index: int = -1) -> Locator:
    """A block on the workspace, by definition id; the last one by default."""
    return page.locator(f'.blocklyWorkspace > {CANVAS} [class~="{kind}"]').nth(index)


def box(locator: Locator) -> FloatRect:
    result = locator.bounding_box()
    assert result
    return result


def scroll_to(page: Page, target: Locator) -> FloatRect:
    """Scroll the open flyout until a block is inside the window."""
    height = page.evaluate("() => innerHeight")
    for _ in range(20):
        settle(page)
        place = box(target)
        bottom = place["y"] + place["height"]
        if bottom < height - 20:
            return place
        flyout = box(page.locator(FLYOUT))
        page.mouse.move(flyout["x"] + 5, height / 2)
        page.mouse.wheel(0, bottom - height + 60)
    raise AssertionError("The block is below the window")


def drag(page: Page, category: str, kind: str, x: float, y: float, index: int = 0) -> None:
    """Drag a new block from the toolbox so its top left corner lands at x, y."""
    page.locator(".blocklyToolboxCategory", has_text=category).click()
    source = page.locator(f'{FLYOUT} [class~="{kind}"]').nth(index)
    source.wait_for(state="visible")
    start = scroll_to(page, source.locator(PATH))
    grip = (6, start["height"] - 14 if start["height"] > 45 else start["height"] / 2)
    page.mouse.move(start["x"] + grip[0], start["y"] + grip[1])
    page.mouse.down()
    page.mouse.move(x + grip[0] + 30, y + grip[1] + 30, steps=4)
    page.mouse.move(x + grip[0], y + grip[1], steps=4)
    page.mouse.up()
    # The dropped block moves to its connection in a later frame.
    settle(page)


def add_below(page: Page, category: str, kind: str, above: Locator) -> Locator:
    """Drag a new block under another one."""
    path = box(above.locator(PATH))
    drag(page, category, kind, path["x"], path["y"] + path["height"] - 4)
    return block(page, kind)


def set_field(page: Page, owner: Locator, value: str, index: int = 0) -> None:
    owner.locator(".blocklyInputField").nth(index).click()
    editor = page.locator(".blocklyHtmlInput")
    editor.fill(value)
    editor.press("Enter")
