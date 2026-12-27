"""Opt-in pause auditions. Local synthetic media, isolated server, muted headless Edge."""
from array import array
import hashlib
import math
from pathlib import Path
import runpy
import shutil

from playwright.sync_api import sync_playwright


h = runpy.run_path(str(Path(__file__).with_name("editor-recovery-day27-e2e.py")))
checked, current, out = h["checked"], h["current"], h["OUT"]


def line(at, text):
    pieces = text.split()
    return dict(start=at, end=at+1, timing="duration", quality=1, text=text,
                words=[dict(start=at+i/len(pieces), end=at+(i+1)/len(pieces), text=word)
                       for i, word in enumerate(pieces)])


def fixture(api):
    # The third 3 s caption gap has a loud anti-phase interruption. Stereo
    # averaging would turn it into a third (unsafe) proposal.
    rate = 16000
    tone = array("h", [round(7500*math.sin(2*math.pi*550*i/rate)) for i in range(rate)])
    channels = array("h", [0]) * (rate*24*2)
    for n in (0, 4, 8, 12, 16, 20, 18):
        i = 2*rate*n + rate
        channels[i:i+2*rate:2] = tone
        channels[i+1:i+2*rate:2] = tone if n != 18 else array("h", [-x for x in tone])
    (out / "tones.raw").write_bytes(channels.tobytes())
    h["ffmpeg"]("-f", "lavfi", "-i", "testsrc2=s=320x180:r=25", "-f", "s16le", "-ar", str(rate),
                "-ac", "2", "-i", "tones.raw", "-t", "24", "-threads", "1", "-c:v", "libx264",
                "-preset", "ultrafast", "-c:a", "aac", "-b:a", "160k", "pauses.mp4")
    video = dict(name="pauses.mp4", mimeType="video/mp4", buffer=(out / "pauses.mp4").read_bytes())
    src = checked(api.post("/api/sources", multipart=dict(video=video, authorized="yes")))["id"]
    draft = "/api/sources/" + src + "/draft"
    route = "/api/clips/" + checked(api.post(draft, data={}))["id"]
    other = checked(api.post(draft, data=dict(newVersion=True)))["id"]
    assert not route.endswith(other)
    captions = [line(i+.5, "Let's go!" if i % 8 == 0 else "Next turn.") for i in range(0, 24, 4)]
    for row in captions[2:]:
        row.update(timing="aligned", language="en")
        if row["start"] < 16:
            del row["quality"]
    edit = dict(revision=1, start=.1, end=23, captions=captions,
                segments=[dict(start=8, end=15), dict(start=.1, end=7), dict(start=16, end=23)],
                titleMode="on", hook="Manual title", titleManualPosition=True, titleY=340,
                layout="crop", cropX=.45, cropY=.6, zoom=1.1, contrast=1.1,
                outputRatio="9:16", outputSize=720, outputFps=25)
    saved = checked(api.patch(route, data=edit))
    assert saved["revision"] == 2 and saved["captions"] == captions
    return route, other


def reveal(page):
    return h["UI"]["reveal"](page, "extra", "#command")


def suggest(page, command="stiltes"):
    box = reveal(page)
    box.fill(command)
    box.press("Enter")
    page.wait_for_function("!document.querySelector('#accept').disabled")
    assert "Pauze 1 van 2" in page.inner_text("#proposal"), page.inner_text("#proposal")


def disabled(page):
    assert page.locator("#accept").is_disabled(), page.inner_text("#proposal")
    assert page.locator("#pauseReview").is_hidden()


def test_ui(page, api, route, other):
    url = route + "/pause-review"
    assert api.post(url, data=dict(revision=1)).status == 409
    report = checked(api.post(url, data=dict(revision=2)))
    print("Stereo measurements", report, flush=True)
    first, second = report["proposals"]
    assert first["part"] == 0 and second["part"] == 1
    assert 9.79 <= first["start"] <= 9.85 and 12.15 <= first["end"] <= 12.21
    assert checked(api.get(route+"/versions"))["revision"] == 2
    h["opened"](page, route)
    page.evaluate("cvEditor.video.muted=true")
    original = current(page)
    box = reveal(page)
    box.fill("verwijder geen stiltes")
    box.press("Enter")
    disabled(page)
    suggest(page, "verwijder stiltes tussen ondertitels")
    page.keyboard.press("Escape")
    disabled(page)
    suggest(page)
    page.click("#pauseSkip")
    assert "Pauze 2 van 2" in page.inner_text("#proposal")
    page.click("#pauseSkip")
    disabled(page)
    suggest(page)
    page.click("#pauseClear")
    disabled(page)
    assert current(page) == original
    # Real player seeks are captured separately from the proposed skip.
    suggest(page)
    for button, expected in (("#pauseBefore", 1), ("#pauseAfter", 2)):
        page.evaluate("""() => {
            const v=cvEditor.video;
            if (!window.jumps) v.addEventListener('seeking',()=>window.jumps.push(v.currentTime));
            window.jumps=[];
        }""")
        page.click(button)
        page.wait_for_function("!cvEditor.video.paused")
        page.wait_for_function("cvEditor.video.paused && !cvEditor.video.seeking")
        jumps = page.evaluate("window.jumps")
        assert len(jumps) == expected, jumps
        if expected == 2:
            assert abs(jumps[1]-first["end"]) < .03, jumps
        assert current(page) == original and page.locator("#accept").is_enabled()
        print(button, jumps, flush=True)
    page.click("#pauseBefore")
    page.wait_for_function("!cvEditor.video.paused")
    page.click("#pauseBefore")
    assert page.evaluate("cvEditor.video.paused")
    page.evaluate("cvEditor.seek(10)")
    disabled(page)
    page.wait_for_function("!cvEditor.video.seeking")
    # Approval affects only one part. Verify every other property, then both undo paths.
    page.set_viewport_size(dict(width=390, height=844))
    suggest(page)
    for name in ("pauseBefore", "pauseAfter", "pauseSkip", "pauseClear", "accept", "undoCommand"):
        control = page.locator("#"+name)
        control.scroll_into_view_if_needed()
        box = control.bounding_box()
        assert box and 0 <= box["x"] and box["x"]+box["width"] <= 391, (name, box)
    page.click("#pauseSkip")
    page.click("#accept")
    edited = dict(original, segments=[original["segments"][0], dict(start=.1, end=second["start"]),
                                    dict(start=second["end"], end=7), original["segments"][2]])
    assert current(page) == edited
    assert page.evaluate("cvEditor.saveDraft()")
    page.click("#undoCommand")
    assert current(page) == original and page.evaluate("cvEditor.saveDraft()")
    page.keyboard.press("Control+y")
    assert current(page) == edited and page.evaluate("cvEditor.saveDraft()")
    page.keyboard.press("Control+z")
    assert current(page) == original and page.evaluate("cvEditor.saveDraft()")
    print("390 px controls, one explicit cut, button and keyboard history verified.", flush=True)
    page.set_viewport_size(dict(width=1440, height=920))
    for guarded in ("d.locks={audio:true}", "d.sourceAudio={offset:.2,volume:.8}"):
        page.evaluate("cvEditor.editDoc(d=>{"+guarded+"})")
        box = reveal(page)
        box.fill("stiltes")
        box.press("Enter")
        page.wait_for_function("/beschermd|extra lagen/.test(document.querySelector('#proposal').textContent)")
        disabled(page)
        page.click("#undoCommand")
        assert current(page) == original and page.evaluate("cvEditor.saveDraft()")
    # A fresh pending edit must be saved before any read-only measurement.
    page.evaluate("cvEditor.editDoc(d=>d.contrast=1.2)")
    suggest(page)
    assert page.evaluate("cvEditor.matches(cvEditor.currentClip().id,cvEditor.currentClip().revision)")
    page.evaluate("cvEditor.editDoc(d=>d.contrast=1.25)")
    disabled(page)
    assert page.evaluate("cvEditor.saveDraft()")
    # Deliver a valid response after a seek, another edit or another clip.
    page.evaluate("""() => {
        const send=window.fetch;
        window.fetch=async (url,...args)=>{
            const r=await send(url,...args);
            if(!String(url).endsWith('/pause-review'))return r;
            const body=await r.json();
            return await new Promise(resolve=>window.releaseReview=(change={})=>{
                window.releaseReview=null;resolve(new Response(JSON.stringify({...body,...change}),{status:200}));
            });
        }
    }""")
    for action in ("wrong id", "wrong revision", "cvEditor.seek(11)", "cvEditor.editDoc(d=>d.contrast=1.3)",
                   "cvEditor.activeDraft().contrast=1.4", "studioOpen("+repr(other)+")"):
        box = reveal(page)
        box.fill("stiltes")
        box.press("Enter")
        page.wait_for_function("!!window.releaseReview")
        if action.startswith("wrong"):
            page.evaluate("change=>window.releaseReview(change)", dict(id=other) if action=="wrong id" else dict(revision=1))
        else:
            page.evaluate(action)
            page.evaluate("window.releaseReview()")
        page.wait_for_function("!cvEditor.video.seeking && cvEditor.video.readyState>=1")
        disabled(page)
        if action.startswith("cvEditor.activeDraft()"):
            page.evaluate("cvEditor.activeDraft().contrast=1.3")
        assert page.evaluate("cvEditor.saveDraft()")
    assert page.evaluate("cvEditor.currentClip().id") == other
    print("Saved before reading. Rejected wrong IDs, old revisions, seeks, draft mutations and clip changes.", flush=True)


def main():
    assert out.resolve() == out and not out.exists()
    out.mkdir(parents=True)
    try:
        with sync_playwright() as pw, h["session"](pw) as (page, api):
            route, other = fixture(api)
            sources = {p: hashlib.sha256(p.read_bytes()).digest()
                       for p in (out / "api" / "uploads").iterdir() if p.is_file()}
            assert sources
            test_ui(page, api, route, other)
            assert all(hashlib.sha256(p.read_bytes()).digest() == digest for p, digest in sources.items())
    finally:
        assert out.resolve() == h["ROOT"] / "test-output" / h["RUN"] and out.name.startswith("editor-recovery-day27-")
        shutil.rmtree(out)


if __name__ == "__main__":
    main()
