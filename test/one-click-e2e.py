"""Exercise the actual start page with intercepted local responses, without a running studio."""
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
SCRIPTS = {"studio-captions.js": "short-captions.js", "name-review.js": "name-review.js", "story-title.js": "story-title.js"}
DEFAULTS = dict(preset="viral-streamer", range="story", selection="auto", storyMix=True, asr=True,
                humorOnly=False, language="auto")


def exercise(page):
    source = dict(id="search", kind="video", platform="YouTube", fullHD=False, name="Original show",
                  media=dict(width=640, height=360, duration=3600, audio=True))
    local = dict(id="local", name="Recording", media=dict(width=1920, height=1080, duration=900, audio=True,
                                                        streams=dict(version=2)))
    failed = dict(id="quality", type="url", sourceId=source["id"], status="failed", clipIds=[],
                  errorCode="SOURCE_QUALITY", qualityLabel="360p")
    linked = dict(id="linked", type="analyze", sourceId=source["id"], status="running", originalVod="12345",
                  stage="Gesprekken lezen", stories=dict(examined=6, matched=4, edited=2, held=2, state="off", read=3, total=7))
    state = dict(sources=[], jobs=[], clips=[], trash=[], monitors=[], downloads=[], settings={},
                 storageBytes=0, hardware=dict(threads=1, ramGB=8), capabilities=dict(urls=True))
    imports, analyses, requests, copies, errors = [], [], [], [], []

    def serve(route):
        req = route.request
        url = urlparse(req.url)
        if url.hostname != "clipverse.invalid":
            errors.append(url.hostname)
            return route.abort()
        path = url.path.strip("/") or "index.html"
        if path == "title-reference.js":
            return route.fulfill(content_type="text/javascript", body="globalThis.clipverseTitleArt={};")
        if path in SCRIPTS:
            return route.fulfill(path=ROOT / "lib" / SCRIPTS[path])
        file = (PUBLIC / path).resolve()
        if PUBLIC in file.parents and file.is_file():
            return route.fulfill(path=file)
        if path == "api/state":
            return route.fulfill(json=state)
        if path == "api/five":
            return route.fulfill(json=dict(terms=[], topics=[], results=[], track=False, handle=""))
        if path == "api/studio-version":
            return route.fulfill(json={"current": True})
        if path in ("api/urls/recognize", "api/urls/inspect"):
            return route.fulfill(json=dict(url=req.post_data_json["url"], platform="YouTube",
                                           title=source["name"], kind="video", liveStatus="video"))
        if path == "api/urls/generate":
            imports.append(req.post_data_json)
            state.update(jobs=[failed], sources=[source])
            return route.fulfill(json=failed)
        if path == "api/sources" and req.method == "POST":
            state["sources"].append(local)
            return route.fulfill(json=local)
        if path == "api/sources/local/video":
            return route.fulfill(status=204)
        if path == "api/sources/local/browser-copy":
            return route.fulfill(status=422, json={"error": "No media in this test"})
        if path == "api/sources/local/analyze":
            analyses.append(req.post_data_json)
            job = dict(id="file", status="queued", type="analyze", sourceId="local")
            state["jobs"].insert(0, job)
            return route.fulfill(json=job)
        if path == "api/sources/search/analyze":
            requests.append(route)
            return
        if path == "api/clips/call/story-copy":
            copies.append(route)
            return
        return route.fulfill(json={} if path == "api/short-presets" else [])

    page.route("**/*", serve)
    page.set_default_timeout(5000)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto("https://clipverse.invalid/#home", wait_until="networkidle")
    assert page.locator("#error").is_hidden()
    assert page.locator("#intakeOptions").get_attribute("open") is None
    assert "MP4" in page.locator("#quickImport .makeTitle").inner_text()
    page.locator("#url").fill("https://www.youtube.com/watch?v=abcde123456")
    page.locator("#generate").click()
    option = page.locator("#importProgress [data-original-vod]")
    option.wait_for()
    assert len(imports) == 1 and not imports[0]["prepareOnly"]
    assert DEFAULTS.items() <= imports[0].items()
    option.click()
    dialog = page.locator("#originalSource")
    link = page.locator("#originalLink")
    send = page.locator("#originalStart")
    assert link.evaluate("(el) => el === document.activeElement")
    assert dialog.evaluate("(el) => el.scrollWidth <= el.clientWidth")
    page.keyboard.press("Escape")
    assert not dialog.is_visible() and not requests
    page.locator('#primaryNav a[href="#queue"]').click()
    page.locator("#allJobs [data-original-vod]").click()
    link.fill("https://twitch.tv/streamer")
    send.click()
    assert link.get_attribute("aria-invalid") == "true" and not requests
    link.fill("https://m.twitch.tv/videos/12345?t=20s")
    with page.expect_request("**/api/sources/search/analyze"):
        send.click()
    page.evaluate("document.querySelector('#originalForm').requestSubmit()")
    assert send.is_disabled() and len(requests) == 1
    assert requests[0].request.post_data_json == {"originalVod": "https://www.twitch.tv/videos/12345"}
    requests[0].fulfill(status=422, json={"error": "Opname niet beschikbaar."})
    page.get_by_text("Opname niet beschikbaar.", exact=True).wait_for()
    assert dialog.is_visible() and send.is_enabled()
    with page.expect_request("**/api/sources/search/analyze"):
        send.click()
    failed["retryBlocked"] = "busy"
    state["jobs"].insert(0, linked)
    requests[1].fulfill(status=202, json=linked)
    row = page.locator('#allJobs [data-task="linked"]')
    row.wait_for()
    assert not dialog.is_visible() and len(requests) == 2
    assert all(value in row.inner_text() for value in ("6 onderzocht", "4 op Twitch gevonden",
                                                       "2 afgewerkt", "2 aangehouden", "3 van 7 tekstblokken"))
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator('#primaryNav a[href="#home"]').click()
    page.locator("#import input[type=file]").set_input_files(
        {"name": "local.mp4", "mimeType": "video/mp4", "buffer": b"local fixture"})
    page.locator("#createSet").click()
    page.locator('#allJobs [data-task="file"]').wait_for()
    assert len(analyses) == 1 and DEFAULTS.items() <= analyses[0].items()
    page.locator('#primaryNav a[href="#home"]').click()
    page.locator("#intakeOptions > summary").click()
    for selector, value in (("preset", "speaker"), ("selection", "3"), ("momentChoice", "funny"),
                            ("duration", "compact"), ("language", "nl"), ("asr", "no")):
        page.locator("#"+selector).select_option(value)
    page.locator("#url").fill("https://www.youtube.com/watch?v=12345abcdef")
    with page.expect_response("**/api/urls/generate"):
        page.locator("#generate").click()
    assert len(imports) == 2 and dict(preset="speaker", selection="3", storyMix=False, range="compact",
                                      language="nl", humorOnly=True, asr=False).items() <= imports[1].items(), imports
    clip = dict(id="call", title="A conversation", start=10, end=20, revision=1, review="pending",
                sourceId=local["id"], preset="viral-streamer", autoGenerated=True, shared=dict(x=0, w=1),
                storyEdit=dict(kind="withdrawn-plan", chapter="sequence"),
                captions=[dict(start=10, end=11, text="Can we talk?", language="en")],
                export=dict(revision=1, media=dict(duration=10), needsReview=True))
    state.update(jobs=[], sources=[local], clips=[clip])
    page.evaluate("""localStorage.setItem('clipverse-editor:call:other', JSON.stringify({
                     revision:1, doc:{segments:[{start:10,end:20}],captions:[]}}))""")
    page.evaluate("refresh()")
    page.evaluate("window.clipLibrary.open({clipIds:['call']})")
    card = page.locator('#clips [data-clip="call"]')
    card.wait_for()
    assert card.locator('[data-refresh-call]').count() == 0
    page.evaluate("localStorage.removeItem('clipverse-editor:call:other')")
    page.evaluate("refresh()")
    button = card.get_by_role("button", name="Gesprek opnieuw monteren", exact=True)
    button.wait_for()
    assert card.locator('[data-story-copy], [data-recut]').count() == 1
    assert "kopie" in button.get_attribute("title") and "origineel" in card.locator('[data-copy-status]').inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    with page.expect_request("**/api/clips/call/story-copy"):
        button.click()
    button.dispatch_event("click")
    assert button.is_disabled() and "Kopie aanvragen" in card.locator('[data-copy-status]').inner_text()
    assert len(copies) == 1 and copies[0].request.post_data_json == dict(revision=1, refreshCall=True)
    state["jobs"] = [dict(id="new", type="export", panelParent="call", status="queued", clipIds=[])]
    copies[0].fulfill(status=202, json=dict(id="copy", jobId="new"))
    page.locator('#allJobs [data-task="new"]').wait_for()
    page.evaluate("window.clipLibrary.open({clipIds:['call']})")
    card.wait_for()
    assert card.locator('[data-refresh-call]').count() == 0
    assert len(copies) == 1 and card.locator("h3").inner_text() == clip["title"]
    # Keep both existing story-copy actions on their original request contract.
    if page.viewport_size["width"] == 1280:
        local["radar"] = {"scan": True}
        for edit, body in [(None, dict(revision=1)), (dict(chapter="sequence", kind="lost-milestone"),
                                                     dict(revision=1, splitScreen=True))]:
            state.update(jobs=[], clips=[dict(clip, storyEdit=edit, frameLayers=dict(origin="blur"))])
            page.evaluate("refresh()")
            page.evaluate("window.clipLibrary.open({clipIds:['call']})")
            actions = card.locator('details[data-key="actions"]')
            if actions.get_attribute("open") is None:
                actions.locator(':scope > summary').click()
            with page.expect_request("**/api/clips/call/story-copy"):
                card.locator('[data-story-copy]').click()
            assert copies[-1].request.post_data_json == body
            copies[-1].fulfill(status=202, json=dict(id="copy", jobId="older"))
            page.wait_for_url("**/#queue")
    assert not errors, errors
    assert page.locator("#error").is_hidden()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True, args=["--disable-gpu"])
        try:
            for width in (320, 390, 1280):
                page = browser.new_page(viewport={"width": width, "height": 640 if width == 320 else 860},
                                        is_mobile=width<600, has_touch=width<600, service_workers="block")
                exercise(page)
                page.close()
                print("Verified", width)
        finally:
            browser.close()
