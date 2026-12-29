"""Opt-in Edge / Playwright smoke test. All requests are fulfilled from local fixtures.

Exercises the actual editor and its PATCH payload. No server, media or credentials.
"""
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
KINDS = ["archive", "split", "focus", "wide", "reaction"]
PLAN = dict(version=1, layout="blur", signature="0:12000", badge=dict(at=1, duration=3, name="Alex"),
            shots=[dict(kind=k, at=2*i, duration=1) for i, k in enumerate(KINDS)])
BASE = dict(sourceId="source", title="Example", start=2, end=14, peak=8, revision=1, layout="blur",
            captions=[], preset="viral-streamer", captionStyle="claugh", hookEnabled=False)
SOURCE = dict(id="source", name="Test", media=dict(width=1920, height=1080, duration=60, audio=False))
SCRIPTS = {"studio-captions.js": "short-captions.js", "name-review.js": "name-review.js", "story-title.js": "story-title.js"}


def check(page):
    call = dict(BASE, id="call", dialoguePlan=PLAN, dialogueOptions={"name": "Alex"})
    state = dict(sources=[SOURCE], clips=[call, dict(BASE, id="other")], jobs=[], trash=[], monitors=[], downloads=[],
                 settings={}, storageBytes=0, hardware=dict(threads=1, ramGB=8), capabilities=dict(urls=False))
    changes, errors = [], []

    def serve(route):
        req = route.request
        path = urlparse(req.url).path.strip("/") or "index.html"
        if path == "title-reference.js":
            return route.fulfill(content_type="text/javascript", body="globalThis.clipverseTitleArt={};")
        if path in SCRIPTS:
            return route.fulfill(path=ROOT / "lib" / SCRIPTS[path])
        file = (PUBLIC / path).resolve()
        if PUBLIC in file.parents and file.is_file():
            return route.fulfill(path=file)
        if path == "api/state":
            return route.fulfill(json=state)
        if path.endswith("/versions"):
            return route.fulfill(json=dict(revision=1, undo=[], redo=[]))
        if path == "api/clips/call" and req.method == "PATCH":
            body = req.post_data_json
            changes.append(body)
            call.update(dialogueOptions=body["dialogueOptions"], revision=body["revision"]+1)
            return route.fulfill(json=call)
        if path.endswith("/waveform"):
            return route.fulfill(json={"peaks": []})
        return route.fulfill(json={} if path == "api/short-presets" else [])

    page.route("**/*", serve)
    page.set_default_timeout(5000)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto("https://clipverse.invalid/#edit", wait_until="networkidle")
    page.evaluate("studioOpen('call')")
    panel = page.locator("#dialogueControls")
    summary = panel.locator("summary")
    summary.click()

    def box(key):
        return panel.locator(f'[data-dialogue="{key}"]')

    name = panel.locator("input[type=text]")
    assert name.input_value() == "Alex"
    box(1).uncheck()
    box("phone").uncheck()
    assert box(1).is_disabled() and box(2).is_disabled() and box(3).is_checked()
    box("phone").check()
    assert not box(1).is_checked() and box(2).is_checked()
    box("archive").uncheck()
    assert box(0).is_disabled()
    # Keep both changes within the same autosave. Version reload uses a real server in versions-e2e.py.
    page.evaluate("document.querySelector('[data-dialogue=badge]').click(); document.querySelector('#undoEdit').click()")
    assert box("badge").is_checked()
    page.locator("#redoEdit").click()
    assert name.is_hidden()
    box("badge").check()
    name.fill("Mika")
    name.press("Tab")
    assert page.evaluate("cvEditor.saveDraft()")
    assert changes[-1]["dialogueOptions"] == dict(enabled=True, phone=True, archive=False, badge=True,
                                                 name="Mika", disabledShots=[1])
    assert "dialoguePlan" not in changes[-1]
    box("enabled").uncheck()
    assert summary.is_hidden()
    box("enabled").check()
    for field, value, reset, hint in [("segments[0].end", 11, 14, "timing"), ("cropX", .2, .5, "beeldindeling")]:
        page.evaluate(f"cvEditor.editDoc(doc=>doc.{field}={value})")
        assert hint in panel.inner_text() and summary.is_hidden()
        page.evaluate(f"cvEditor.editDoc(doc=>doc.{field}={reset})")
        assert "Rendercontrole" in panel.inner_text()
    page.evaluate("cvEditor.editDoc(doc=>doc.locks.inserts=true)")
    assert box("enabled").is_disabled()
    page.evaluate("studioOpen('other')")
    assert panel.is_hidden()
    page.evaluate("studioOpen('call')")
    assert panel.is_visible()
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True, args=["--disable-background-networking", "--disable-gpu"])
        try:
            context = browser.new_context(offline=True, service_workers="block", viewport=dict(width=1366, height=780))
            check(context.new_page())
        finally:
            browser.close()
