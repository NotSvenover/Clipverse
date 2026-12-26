"""Exercise source-time controls and pending saves in an isolated local editor."""
import importlib.util
import os
from pathlib import Path
import socket


def fixture_module():
    if "CLIPVERSE_TEST_PORT" not in os.environ:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            os.environ["CLIPVERSE_TEST_PORT"] = str(sock.getsockname()[1])
    spec = importlib.util.spec_from_file_location("versions_ui", Path(__file__).with_name("versions-e2e.py"))
    fixture = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fixture)
    return fixture


# Reuse the fixture video as a seekable stand-in for both assets. The assertions
# concern playhead coordinates and revision checks, not encoded frame contents.
SETUP = """
 clip.segments=[{start:4,end:6},{start:1,end:3}];
 clip.speed=2;
 const asset={revision:1,sourceSegments:clip.segments,speed:2,file:'clock.mp4',media:info};
 require('node:fs').copyFileSync(file,path.join(folder,'exports',asset.file));
 clip.preview=asset;
 clip.export={...asset,thumbnail:'clock.jpg'};
"""


def exercise(page, clip):
    fixture.loaded(page, clip)
    proof = page.locator('#previewModes [data-mode="proof"]')
    assert proof.is_enabled()
    for mode in ("proof", "export"):
        for action in ("splitEdit", "addCaption"):
            page.evaluate("mode=>{cvEditor.video.currentTime=5;setMode(mode)}", mode)
            page.wait_for_function("() => renderVideo.readyState >= 2 && !renderVideo.seeking")
            page.evaluate("() => {renderVideo.currentTime=1.5}")
            page.wait_for_function("() => !renderVideo.seeking && renderVideo.currentTime === 1.5")
            # Keep edit and undo in one task, before the debounced save.
            outcome = page.evaluate("""async action=>{
                const hidden=cvEditor.video.currentTime;
                document.getElementById(action).click();
                const doc=cvEditor.activeDraft();
                const measured=action==='splitEdit'?doc.segments[1].end:doc.captions.at(-1).start;
                const dirty=document.querySelector('[data-mode=proof]').disabled;
                await cvEditor.restoreHistory('undo');
                return {hidden,measured,dirty,segments:cvEditor.activeDraft().segments.length};
            }""", action)
            assert outcome == {"hidden": 5, "measured": 2, "dirty": True, "segments": 2}, (mode, action, outcome)
            assert proof.is_enabled()

    # Hold the real PATCH after dirty clears. A stale proof must stay inaccessible
    # even from a queued mode switch or a refresh of the current clip list.
    page.evaluate("""()=>{
        const send=window.fetch;
        const gate=new Promise(resolve=>window.releaseSave=resolve);
        window.fetch=async (url,options)=>{
            if(options?.method==='PATCH'){
                window.fetch=send;
                await gate;
            }
            return send(url,options);
        };
        cvEditor.editDoc(doc=>{doc.hook='New opening'});
        void cvEditor.saveDraft();
    }""")
    page.wait_for_function("() => !!cvVersionEditor.entry().pending && !cvVersionEditor.entry().dirty")
    page.evaluate("() => {refreshBrowser();setMode('proof')}")
    assert proof.is_disabled()
    assert page.locator("#previewStage").get_attribute("data-mode") == "edit"
    page.evaluate("() => releaseSave()")
    fixture.saved(page, 2)
    assert proof.is_disabled()
    fixture.panel(page)
    slider = page.locator("#versionSeek")
    assert (slider.get_attribute("min"), slider.get_attribute("max")) == ("1", "6")
    for t in (2, 5):
        slider.evaluate("(el,t)=>{el.value=t;el.dispatchEvent(new Event('input'))}", t)
        page.wait_for_function("t=>!cvEditor.video.seeking && cvEditor.video.currentTime===t", arg=t)
    page.click("#versionClose")
    for action, revision, title in (("undo", 3, "First title"), ("redo", 4, "New opening")):
        page.click(f"#{action}Edit")
        fixture.saved(page, revision)
        assert fixture.server_clip(page.context, clip)["hook"] == title
    page.reload()
    page.wait_for_function("() => window.cvEditor?.activeDraft()?.hook === 'New opening'")
    assert proof.is_disabled()


def run_browser(fixture, clip, check=exercise):
    with fixture.sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True,
                                     args=["--disable-background-networking", "--disable-gpu", "--mute-audio"])
        try:
            ctx = browser.new_context(viewport={"width": 1420, "height": 940})
            ctx.set_default_timeout(8000)
            ctx.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(fixture.HOST + "/") else route.abort())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            check(page, clip)
            assert not errors, errors
            print("Browser checks passed with no page errors.")
        finally:
            browser.close()


if __name__ == "__main__":
    fixture = fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fixture.FIXTURE.count(marker) == 1
    fixture.FIXTURE = fixture.FIXTURE.replace(marker, SETUP + marker)
    fixture.run_browser = lambda clip: run_browser(fixture, clip)
    fixture.main()
