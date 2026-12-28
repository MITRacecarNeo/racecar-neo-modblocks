"""Save a picture of the blocks of each program, made by the test editor."""

import argparse
import functools
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

EDITOR = Path(__file__).resolve().parent.parent / "build" / "editor"
TIMEOUT = 60000


class Handler(SimpleHTTPRequestHandler):
    # Windows can map .js to text/plain, which browsers refuse for modules.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def log_message(self, format: str, *args: object) -> None:
        pass


@contextmanager
def serve_editor() -> Iterator[str]:
    """The address of the built test editor on this computer."""
    if not (EDITOR / "index.html").exists():
        sys.exit("Run npm run build:editor first.")
    handler = functools.partial(Handler, directory=str(EDITOR))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/"
    finally:
        server.shutdown()


def save_picture(page: Page, program: Path, target: Path) -> str:
    """Save the picture. Returns the editor's message if it cannot open the program."""
    page.reload()
    page.locator("#name").fill("")
    page.set_input_files("#file", str(program))
    page.wait_for_function(
        "() => document.querySelector('#name').value"
        " || document.querySelector('#status').textContent.includes(': ')"
    )
    if not page.locator("#name").input_value():
        return (page.locator("#status").text_content() or "")[2:]
    with page.expect_download() as download:
        page.locator("#picture").click()
    download.value.save_as(target)
    return ""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("programs", type=Path, nargs="+", help="saved programs or Python files")
    programs: list[Path] = parser.parse_args().programs
    failed = False
    with serve_editor() as address, sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()
        page.set_default_timeout(TIMEOUT)
        page.goto(address)
        for program in programs:
            target = program.with_name(f"{program.name.split('.')[0]}.png")
            error = save_picture(page, program, target)
            failed = failed or bool(error)
            print(error or target, file=sys.stderr if error else sys.stdout)
        browser.close()
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
