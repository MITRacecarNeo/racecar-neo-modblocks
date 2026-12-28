"""A browser page with the built test editor."""

from collections.abc import Iterator

import pytest
from export_pictures import serve_editor
from playwright.sync_api import Browser, Page, sync_playwright


@pytest.fixture(scope="session")
def address() -> Iterator[str]:
    with serve_editor() as address:
        yield address


@pytest.fixture(scope="session")
def browser() -> Iterator[Browser]:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        yield browser
        browser.close()


@pytest.fixture
def page(browser: Browser, address: str) -> Iterator[Page]:
    page = browser.new_page(viewport={"width": 1600, "height": 1000})
    page.set_default_timeout(5000)
    page.set_default_navigation_timeout(30000)
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(address)
    yield page
    page.close()
    assert errors == []
