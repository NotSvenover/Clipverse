"""Keyboard journey through real version comparisons, saves, recovery and export."""
import os
from pathlib import Path
import runpy
import shutil
import time

from playwright.sync_api import sync_playwright

os.environ.setdefault("CLIPVERSE_TEST_PORT", "3448")
ui = runpy.run_path(str(Path(__file__).with_name("versions-e2e.py")))
HOST = ui["HOST"]


def reach(page, selector, reverse=False):
    for _ in range(120):
        if page.evaluate("s=>document.activeElement?.matches(s)", selector):
            return
        page.keyboard.press("Shift+Tab" if reverse else "Tab")
    raise AssertionError(("Unreachable", selector, page.evaluate("document.activeElement.outerHTML.slice(0,120)")))


def check(page, clip):
    press = page.keyboard.press
    current = lambda: ui["server_clip"](page.context, clip)
    saved = lambda rev: ui["saved"](page, rev)

    def opened():
        reach(page, "#openVersions")
        press("Enter")
        page.wait_for_selector("#versionPanel[open] #versionPart:enabled")
        reach(page, "#versionPart")

    def part(key, name):
        press(key)
        page.wait_for_function(
            "v=>versionPart.value===v && !versionPart.disabled", arg=name)
        assert page.evaluate("document.activeElement.id") == "versionPart", (
            "Focus lost selecting", name, page.evaluate("document.activeElement.tagName"))

    page.goto(HOST+"/#home", wait_until="networkidle")
    page.evaluate("id=>sessionStorage.setItem('clipverse-open-clip',id)", clip)
    page.goto(HOST+"/#edit", wait_until="networkidle")
    page.wait_for_function("window.cvEditor && cvEditor.activeDraft() && cvEditor.video.readyState>=2")
    opened()
    part("ArrowDown", "title")
    part("ArrowDown", "captions")
    for name in ("camera", "gameplay", "layout", "timeline", "audio", "inserts", "output", "review"):
        part("ArrowDown", name)
    part("Home", "all")
    part("ArrowDown", "title")
    part("ArrowDown", "captions")
    reach(page, "#versionLock")
    press("Enter")
    saved(2)
    page.wait_for_selector('#versionLock[aria-pressed=true]:enabled')
    assert page.evaluate("document.activeElement.id") == "versionLock"
    press("Escape")
    assert current()["locks"] == {"captions": True}
    print("All version groups and focus after locking passed", flush=True)

    reach(page, ".wbTools button")
    before = page.evaluate("cvEditor.video.currentTime")
    press("Home")
    for name in ("title", "caption", "cut", "layers", "audio", "output", "extra", "frame"):
        press("ArrowRight")
        assert page.evaluate("document.activeElement.dataset.tool") == name
        assert page.locator("#wb-"+name).is_visible(), name
    press("ArrowLeft")
    press("ArrowLeft")
    assert page.evaluate("cvEditor.video.currentTime") == before
    reach(page, '[data-setting="review"]')
    press("ArrowDown")
    saved(3)
    assert current()["review"] == "approved"
    reach(page, ".wbTools button", reverse=True)
    press("Home")
    press("ArrowRight")
    reach(page, '[data-setting="hook"]')
    press("Control+a")
    page.keyboard.type("My own title")
    press("Tab")
    saved(4)
    edit = current()
    assert edit["hook"] == "My own title"
    print("Panel movement, review and manual edit passed", flush=True)
    opened()
    part("End", "review")
    assert "Nog beoordelen" in page.inner_text("#versionOldSummary")
    assert "Goedgekeurd" in page.inner_text("#versionNewSummary")
    reach(page, "#versionRestore")
    press("Enter")
    saved(5)
    page.wait_for_selector("#versionPanel", state="hidden")
    restored = current()
    assert restored.get("review", "pending") == "pending"
    for key in ("hook", "captions", "locks", "layout", "cropX", "segments"):
        assert restored.get(key) == edit.get(key), key
    page.reload(wait_until="networkidle")
    page.wait_for_function("window.cvEditor && cvEditor.activeDraft() && cvEditor.video.readyState>=2")
    page.wait_for_selector("#undoEdit:enabled")
    reach(page, "#undoEdit")
    press("Control+z")
    saved(6)
    assert current()["review"] == "approved"
    press("Control+y")
    saved(7)
    assert current().get("review", "pending") == "pending"
    print("Partial reset, reopen and undo/redo passed", flush=True)
    reach(page, "#studioExport")
    press("Enter")
    for _ in range(160):
        final = current()
        if (final.get("export") or {}).get("revision") == 7:
            break
        time.sleep(.25)
    assert final["export"]["revision"] == final["revision"] == 7
    assert final["hook"] == "My own title" and final["locks"] == {"captions": True}
    assert final["captions"] == edit["captions"]
    media = final["export"]["media"]
    assert media["audio"] and (media["width"], media["height"]) == (720, 1280)
    assert abs(media["duration"]-5) < .2
    print("Revision 7 exported with audio and manual edit", flush=True)


def exercise(clip):
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True,
                                     args=["--disable-background-networking", "--disable-gpu"])
        try:
            ctx = browser.new_context(viewport={"width": 1366, "height": 768})
            ctx.set_default_timeout(6000)
            ctx.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(HOST+"/") else route.abort())
            page = ctx.new_page()
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            check(page, clip)
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    folder = ui["FOLDER"]
    assert folder.parent == ui["ROOT"]/"test-output" and not folder.exists()
    ui["main"].__globals__["run_browser"] = exercise
    try:
        ui["main"]()
    finally:
        if folder.is_dir() and not folder.is_symlink():
            shutil.rmtree(folder)
