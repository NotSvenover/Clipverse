"""Use the real editor against a local, intercepted PATCH. No server or media needed."""
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = {"studio-captions.js": "short-captions.js", "name-review.js": "name-review.js", "story-title.js": "story-title.js"}


def check(page):
    cues = [dict(start=1, end=2, text="Hello!", timing="aligned", speaker="Alex",
                 words=[dict(start=1.1, end=1.9, text="Hello!", checkText=True, cutSound=True)]),
            dict(start=2, end=3, text="Welcome back.")]
    clip = dict(id="edit", sourceId="source", revision=1, start=0, end=5, layout="blur", title="Example",
                preset="viral-streamer", titleMode="auto", captions=cues, captionStyle="claugh", captionBottom=480)
    source = dict(id="source", name="Recording", media=dict(width=1920, height=1080, duration=6, audio=False))
    state = dict(clips=[clip], sources=[source], jobs=[], monitors=[], trash=[], downloads=[], settings={},
                 hardware=dict(threads=1, ramGB=8), capabilities=dict(urls=False), storageBytes=0)
    errors, changes = [], []

    def serve(route):
        req = route.request
        url = urlparse(req.url)
        if url.hostname != "clipverse.invalid":
            return route.abort()
        path = url.path.strip("/") or "index.html"
        if path == "title-reference.js":
            return route.fulfill(content_type="text/javascript", body="globalThis.clipverseTitleArt={};")
        if path in SCRIPTS:
            return route.fulfill(path=ROOT / "lib" / SCRIPTS[path])
        file = (ROOT / "public" / path).resolve()
        if ROOT / "public" in file.parents and file.is_file():
            return route.fulfill(path=file)
        if path == "api/state":
            return route.fulfill(json=state)
        if path.endswith("/versions"):
            return route.fulfill(json=dict(revision=clip["revision"], undo=[], redo=[]))
        if path == "api/clips/edit" and req.method == "PATCH":
            body = req.post_data_json
            changes.append(body)
            clip.update(captions=body["captions"], locks=body["locks"], revision=body["revision"]+1)
            return route.fulfill(json=clip)
        if path.endswith("/waveform"):
            return route.fulfill(json={"peaks": []})
        return route.fulfill(json={} if path == "api/short-presets" else [])

    page.route("**/*", serve)
    page.set_default_timeout(5000)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto("https://clipverse.invalid/#edit", wait_until="networkidle")
    page.evaluate("studioOpen('edit')")
    page.locator('[data-tool="caption"]').click()

    def field(index):
        row = page.locator(f'#captionList [data-cue-options="{index}"]')
        if row.get_attribute("open") is None:
            row.locator("summary").click()
        return row.locator('select[data-field="position"]')

    first = field(0)
    assert first.locator("option").all_text_contents() == ["Standaard", "Bovenin", "Onderin"]
    before = page.evaluate("cvEditor.activeDraft()")
    with page.expect_response("**/api/clips/edit"):
        first.select_option("top")
        page.evaluate("document.querySelector('#undoEdit').click()")
        assert page.evaluate("cvEditor.activeDraft()") == before
        page.evaluate("document.querySelector('#redoEdit').click()")
    assert changes[-1]["captions"] == [dict(cues[0], position="top"), cues[1]]
    assert field(0).input_value() == "top"
    second = field(1)
    second.select_option("bottom")
    first.select_option("")
    expected = [cues[0], dict(cues[1], position="bottom")]
    assert page.evaluate("cvEditor.activeDraft()") == dict(before, captions=expected)
    assert page.evaluate("cvEditor.saveDraft()")
    assert changes[-1]["captions"] == expected
    assert page.evaluate("cvVersionEditor.lock('captions',true)")
    assert first.is_disabled() and second.is_disabled()
    first.evaluate("el=>{el.value='top';el.dispatchEvent(new Event('change',{bubbles:true}))}")
    assert page.evaluate("cvEditor.activeDraft().captions") == expected
    assert page.evaluate("cvVersionEditor.lock('captions',false)")
    assert first.is_enabled() and second.input_value() == "bottom"
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True, args=["--disable-gpu"])
        try:
            check(browser.new_page(service_workers="block"))
        finally:
            browser.close()
