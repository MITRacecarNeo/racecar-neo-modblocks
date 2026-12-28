"""Draw docs/images/overview.png from its page, its example program, and the test editor."""

import html
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from export_pictures import save_picture, serve_editor
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
IMAGES = ROOT / "docs" / "images"
PROGRAM = IMAGES / "overview.blocks.json"
# Block category of each library part in the example.
CATEGORIES = {
    "rc.drive": "drive",
    "rc.controller": "gamepad",
    "rc.lidar": "sensor",
    "rc_utils": "sensor",
    "rc.led": "display",
}


def highlight(code: str) -> str:
    """HTML of the program, with each library call in the color of its block."""
    parts = "|".join(map(re.escape, CATEGORIES))
    return re.sub(
        rf"\b({parts})\.\w+(?=\()",
        lambda match: f'<mark class="{CATEGORIES[match[1]]}">{match[0]}</mark>',
        html.escape(code, quote=False).rstrip(),
    )


def main() -> int:
    command = ["node", str(ROOT / "build" / "cli.js"), str(PROGRAM)]
    code = subprocess.run(command, capture_output=True, encoding="utf-8", check=True).stdout
    template = (IMAGES / "overview.html").read_text(encoding="utf-8")
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        blocks = Path(folder) / "blocks.png"
        with serve_editor() as address:
            page = browser.new_page()
            page.goto(address)
            error = save_picture(page, PROGRAM, blocks)
        if error:
            print(error, file=sys.stderr)
            return 1
        text = template.replace("{blocks}", blocks.as_uri()).replace("{code}", highlight(code))
        # The filled page is in another folder, so its images and fonts need this address.
        text = text.replace("<head>", f'<head><base href="{IMAGES.as_uri()}/" />', 1)
        filled = Path(folder) / "overview.html"
        filled.write_text(text, encoding="utf-8")
        page = browser.new_page(viewport={"width": 1120, "height": 800}, device_scale_factor=2)
        page.goto(filled.as_uri())
        page.evaluate("() => document.fonts.ready")
        page.screenshot(path=IMAGES / "overview.png", full_page=True)
        browser.close()
    print(IMAGES / "overview.png")
    return 0


if __name__ == "__main__":
    sys.exit(main())
