"""Opt-in editor recovery regression. Requires Edge, Playwright and local FFmpeg.

Restart the real Node process and the headless browser on the same isolated
database and temporary profile. No user media, desktop launcher or remote API.
"""
from contextlib import contextmanager
import hashlib
import math
import os
from pathlib import Path
import runpy
import shutil
import socket
import subprocess
import time
import uuid

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
UI = runpy.run_path(str(ROOT / "test" / "versions-e2e.py"))
PORT = int(os.environ.get("CLIPVERSE_TEST_PORT", "3574"))
HOST = f"http://127.0.0.1:{PORT}"
RUN = "editor-recovery-day27-" + uuid.uuid4().hex
OUT = ROOT / "test-output" / RUN
FLAGS = (subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS) if os.name == "nt" else 0
FFMPEG = ROOT / "data" / "tools" / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
START = """
const path=require('node:path');
const name=process.env.CLIPVERSE_TEST_RUN;
if(!/^editor-recovery-day27-[a-f0-9]{32}$/.test(name)||process.env.CLIPVERSE_CPU_ONLY!=='1')throw Error('Missing fixture');
const dir=path.resolve('test-output',name,'api');
const {app,db}=require('./server'),media=require('./lib/media');
if(media.scratchDirectory()!==path.join(dir,'tmp')||
   path.relative(path.join(dir,'clipverse.sqlite'),db.prepare('PRAGMA database_list').get().file))
 throw Error('Wrong fixture path');
media.configure({threads:()=>1,mode:()=>'eco'});
const server=app.listen(Number(process.env.CLIPVERSE_TEST_PORT),'127.0.0.1',()=>console.log('READY '+name));
process.stdin.resume();
process.stdin.once('end',()=>{server.closeAllConnections();server.close(()=>{db.close();process.exit(0)})});
setTimeout(()=>process.exit(1),150000).unref();
"""


@contextmanager
def session(pw):
    with socket.socket() as sock:
        if sock.connect_ex(("127.0.0.1", PORT)) == 0:
            raise RuntimeError(f"Local port {PORT} already in use")
    env = dict(os.environ, CLIPVERSE_TEST_RUN=RUN, CLIPVERSE_TEST_PORT=str(PORT), CLIPVERSE_CPU_ONLY="1")
    server = subprocess.Popen(["node", "-e", START], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              env=env, creationflags=FLAGS, text=True)
    try:
        if not any(line.strip() == "READY " + RUN for line in server.stdout):
            raise RuntimeError("Could not start isolated server")
        context = pw.chromium.launch_persistent_context(
            user_data_dir=str(OUT / "browser"), channel="msedge", headless=True,
            args=["--disable-gpu", "--disable-background-networking"],
            base_url=HOST, viewport=dict(width=1440, height=920))
        try:
            context.set_default_timeout(12000)
            context.route("**/*", lambda route: route.continue_()
                          if route.request.url.startswith(HOST + "/") else route.abort())
            errors = []
            page = context.new_page()
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.on("dialog", lambda dialog: dialog.accept())
            yield page, context.request
            assert not errors, errors
        finally:
            context.close()
    finally:
        server.stdin.close()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.terminate()
            server.wait(timeout=5)
            raise
        server.stdout.close()
    assert server.returncode == 0


def ffmpeg(*args):
    return subprocess.run([str(FFMPEG), "-v", "error", "-threads", "1", *args], cwd=OUT,
                          creationflags=FLAGS, capture_output=True, check=True).stdout


def checked(response):
    assert response.ok, response.text()
    return response.json()


def source(api, name, signal, duration, sound=False):
    inputs = ["-f", "lavfi", "-i", signal]
    if not sound:
        inputs += ["-f", "lavfi", "-i", "sine=f=310:r=48000", "-c:v", "libx264",
                   "-threads", "1", "-preset", "ultrafast", "-c:a", "aac"]
    ffmpeg(*inputs, "-t", str(duration), name)
    media = dict(name=name, mimeType="audio/wav" if sound else "video/mp4", buffer=(OUT / name).read_bytes())
    if sound:
        return checked(api.post("/api/cinematic/music", multipart=dict(music=media, use="effect")))["id"]
    return checked(api.post("/api/sources", multipart=dict(video=media, authorized="yes")))["id"]


def fixture(page, api):
    main = source(api, "source.mp4", "testsrc2=s=320x180:r=25", 7.5)
    insert = source(api, "insert.mp4", "color=red:s=160x90:r=25", 1.5)
    a = source(api, "first.wav", "sine=f=1100:r=48000", 1.5, True)
    b = source(api, "second.wav", "sine=f=1700:r=48000", 1.5, True)
    clip = checked(api.post("/api/sources/" + main + "/draft", data={}))["id"]
    page.goto("/#home", wait_until="networkidle")
    frame = page.evaluate("""() => {
        const F=clipFraming,initial=F.initialLayers({layout:'camera',cropX:.28,gameFocus:.62},16/9,false);
        const base={...initial,initial,layout:'camera',origin:'viral',shots:[]};
        const shot=F.override(base,{camera:F.layer({...base.camera,w:620,x:125})},{start:.4,end:3.4});
        return F.override(shot,{gameplay:F.layer({...base.gameplay,w:920,x:85})},{start:3.4,end:6.9});
    }""")
    rights = dict(credit="Synthetic fixture", cleared=True)
    layers = [
        dict(id="red", kind="insert", at=.38, duration=.6, seek=.15, size=.32, assetId=insert, **rights),
        dict(id="one", kind="sound", at=.4, duration=.7, seek=.2, volume=.42, fadeIn=.04, assetId=a, **rights),
        dict(id="slow", kind="replay", at=1.2, duration=.8, seek=4.2, rate=.5, x=.32, y=.57, size=.46),
        dict(id="cut", kind="transition", style="black", at=2.5, duration=.2),
        dict(id="two", kind="sound", at=2.7, duration=.7, seek=.4, volume=.55, fadeOut=.03, assetId=b, **rights),
        dict(id="dark", kind="effect", style="dim", at=3.3, duration=.5),
        dict(id="label", kind="text", text="Round two", at=3.7, duration=.8, motion="smooth", x=.6, y=.64)
    ]
    manual = dict(manual=True, speaker="Announcer", start=.9, end=2.2, text="Watch closely",
                  words=[dict(text="Watch", start=.9, end=1.4, emphasis=True),
                         dict(text="closely", start=1.4, end=2.2, breakBefore=True)])
    edit = dict(revision=1, start=.4, end=6.9, segments=[dict(start=.4, end=6.9)], speed=1.25,
                captions=[manual, dict(start=4.3, end=5.8, text="Who gets there first?")],
                hook="Saved title", titleMode="on", titleManualPosition=True, titleY=340,
                titlePlacement="overlay", captionStyle="bold", normalizeAudio=False,
                sourceAudio=dict(offset=.08, volume=.38, fadeIn=.04, fadeOut=.1),
                layout="camera", preset="context", frameLayers=frame, layers=layers,
                locks=dict(camera=True, gameplay=True, captions=True, output=True),
                outputRatio="9:16", outputSize=720, outputFps=25)
    route = "/api/clips/" + clip
    saved = checked(api.patch(route, data=edit))
    assert saved["revision"] == 2 and len(saved["frameLayers"]["shots"]) == 2
    return route


def opened(page, route):
    page.goto("/#home", wait_until="networkidle")
    page.evaluate("async id=>{await refresh();studioOpen(id)}", route.rsplit("/", 1)[1])
    page.wait_for_function("cvEditor.activeDraft() && cvEditor.video.readyState>=2 && !cvEditor.video.seeking")


def doc(api, route, revision):
    return checked(api.get(route + "/versions/" + str(revision)))["doc"]


def current(page):
    return page.evaluate("cvEditor.activeDraft()")


def failed(page):
    page.wait_for_function("""() => {
        const e=cvVersionEditor.entry();
        return e.dirty && !e.pending && e.message.startsWith('Opslaan mislukt.');
    }""")


def pending_recovery(page):
    page.wait_for_selector("#recoverDraft:visible")
    assert page.locator("#studioExport").is_disabled()
    assert page.evaluate("!!cvVersionEditor.entry().conflict")


def no_conflict(page):
    assert not page.evaluate("!!cvVersionEditor.entry().conflict")
    assert not page.evaluate("""Object.keys(localStorage).some(
        k=>k.startsWith('clipverse-editor:'+cvVersionEditor.entry().id+':'))""")


def interrupt_twice(page, api, route):
    before = doc(api, route, 2)
    opened(page, route)
    UI["saved"](page, 2)
    assert current(page)["segments"] == before["segments"]
    page.route("**" + route, lambda r: r.abort() if r.request.method == "PATCH" else r.continue_())
    UI["tool"](page, "cut")
    page.locator("#segmentEnd").fill("6.65")
    page.locator("#segmentEnd").blur()
    page.evaluate("cvEditor.seek(3.4)")
    page.wait_for_function("cvEditor.video.readyState>=2 && !cvEditor.video.seeking")
    page.click("#splitEdit")
    page.locator('.wbSequence [data-move="earlier"]:enabled').first.click()
    UI["edit_title"](page, "First offline edit")
    failed(page)
    first = current(page)
    assert first["segments"] == [dict(start=3.4, end=6.65), dict(start=.4, end=3.4)], first["segments"]
    assert before["layers"] == first["layers"]
    assert before["frameLayers"] == first["frameLayers"]
    page.reload(wait_until="networkidle")
    pending_recovery(page)
    assert current(page) == first
    # A user can edit the visible local draft before making the choice.
    # A second refresh must not orphan the first copy after recovery.
    UI["edit_title"](page, "Edited before choosing")
    pending_recovery(page)
    page.reload(wait_until="networkidle")
    pending_recovery(page)
    assert current(page)["hook"] == "Edited before choosing"
    page.click("#recoverDraft")
    failed(page)
    UI["tool"](page, "layers")
    page.click('[data-layer-id="two"]')
    at = page.locator('#cvLayerEdit [data-layer-field="at"]')
    at.fill("2.9")
    at.blur()
    UI["edit_title"](page, "Latest offline edit")
    failed(page)
    last = current(page)
    assert last["layers"] == [dict(item, at=2.9) if item["id"] == "two" else item for item in first["layers"]]
    assert checked(api.get(route + "/versions"))["revision"] == 2
    assert doc(api, route, 2) == before
    return last


def export(api, route, revision):
    job_id = checked(api.post(route + "/export", data=dict(revision=revision)))["id"]
    deadline = time.monotonic() + 55
    while time.monotonic() < deadline:
        state = checked(api.get("/api/state"))
        job = next(item for item in state["jobs"] if item["id"] == job_id)
        if job["status"] == "done":
            break
        assert job["status"] in ["queued", "running"], job.get("error")
        time.sleep(.2)
    assert job["status"] == "done"
    clip = next(item for item in state["clips"] if item["id"] == route.rsplit("/", 1)[1])
    output = clip["export"]
    assert output["revision"] == revision and output["encoder"] == "libx264"
    assert abs(output["media"]["duration"] - 5) < .1
    path = OUT / "api" / "exports" / output["file"]
    assert path.resolve().parent == (OUT / "api" / "exports").resolve()
    pcm = memoryview(ffmpeg("-i", str(path), "-vn", "-ar", "8000", "-ac", "1", "-f", "f32le", "-")).cast("f")
    for frequency, start, end in [(1100, .4, 1.1), (1700, 2.9, 3.6)]:
        wave = [complex(math.cos(t), math.sin(t)) for t in (2*math.pi*i*frequency/8000 for i in range(400))]
        for at, audible in [(start-.1, False), (start+.08, True), (end-.13, True), (end+.05, False)]:
            pos = round(at * 8000)
            fragment = pcm[pos:pos+len(wave)]
            assert len(fragment) == len(wave)
            level = abs(sum(x*y for x, y in zip(fragment, wave))) * 2 / len(wave)
            assert (level > .012 if audible else level < .002), (frequency, at, level)
    hashes = ffmpeg("-i", str(path), "-map", "0:v", "-map", "0:a", "-f", "streamhash", "-")
    assert b"0,v,SHA256=" in hashes and b"1,a,SHA256=" in hashes
    return hashes


def check_unchanged(expected, actual, keys):
    for key in keys:
        assert actual[key] == expected[key], (key, actual[key], expected[key])


def recover_and_regenerate(page, api, route, last):
    opened(page, route)
    pending_recovery(page)
    assert current(page) == last
    assert checked(api.get(route + "/versions"))["revision"] == 2
    with page.expect_response(lambda r: r.url == HOST + route and r.request.method == "PATCH") as write:
        page.click("#recoverDraft")
    sent = write.value.request.post_data_json
    assert (sent["revision"], sent.get("editReason")) == (2, "recover"), sent.get("editReason")
    assert checked(write.value)["revision"] == 3
    UI["saved"](page, 3)
    saved = doc(api, route, 3)
    check_unchanged(last, saved, ["segments", "speed", "frameLayers", "layers", "sourceAudio", "locks",
                                "captions", "hook", "titleY", "outputRatio", "outputSize", "outputFps"])
    history = checked(api.get(route + "/versions"))
    assert history["revision"] == 3 and history["versions"][0]["reason"] == "recover", history
    page.reload(wait_until="networkidle")
    page.wait_for_function("cvEditor.activeDraft() && cvEditor.video.readyState>=2")
    no_conflict(page)
    UI["saved"](page, 3)
    assert current(page)["hook"] == "Latest offline edit"
    first_export = export(api, route, 3)
    UI["panel"](page)
    UI["select_part"](page, "title")
    page.click("#versionRegenerate")
    page.get_by_role("button", name="Advies gebruiken", exact=True).click()
    UI["saved"](page, 4)
    revised = doc(api, route, 4)
    assert revised["titleMode"] == "auto"
    check_unchanged(saved, revised, ["segments", "speed", "layers", "frameLayers", "sourceAudio", "locks",
                                    "captions", "outputRatio", "outputSize", "outputFps"])
    return first_export, saved, revised


def verify_history(page, api, route, first_export, saved, revised):
    opened(page, route)
    no_conflict(page)
    UI["saved"](page, 4)
    assert doc(api, route, 4) == revised
    for revision, direction, expected in [(5, "undo", saved), (6, "redo", revised), (7, "undo", saved)]:
        page.click("#" + direction + "Edit")
        UI["saved"](page, revision)
        assert doc(api, route, revision) == expected
        page.reload(wait_until="networkidle")
        page.wait_for_function("cvEditor.activeDraft() && cvEditor.video.readyState>=2")
        no_conflict(page)
    assert export(api, route, 7) == first_export
    print(first_export.decode().strip(), flush=True)


def separate_tabs(page, api, route):
    # The first tab can still edit the recovery copy currently shown elsewhere.
    page.route("**" + route, lambda r: r.abort() if r.request.method == "PATCH" else r.continue_())
    UI["edit_title"](page, "Earlier draft in tab A")
    failed(page)
    other = page.context.new_page()
    other.on("dialog", lambda dialog: dialog.accept())
    try:
        opened(other, route)
        pending_recovery(other)
        assert current(other)["hook"] == "Earlier draft in tab A"
        UI["edit_title"](other, "New draft in tab B")
        other.reload(wait_until="networkidle")
        pending_recovery(other)
        assert current(other)["hook"] == "New draft in tab B"
        UI["edit_title"](page, "Later draft in tab A")
        failed(page)
        other.click("#recoverDraft")
        UI["saved"](other, 8)
        assert doc(api, route, 8)["hook"] == "New draft in tab B"
    finally:
        other.close()
    page.reload(wait_until="networkidle")
    pending_recovery(page)
    assert current(page)["hook"] == "Later draft in tab A"
    # Fail both copies of the save. A quota error must leave the sole intact
    # version in place until the next successful local or server write.
    page.evaluate("""() => {
        const put=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
            if(key.startsWith('clipverse-editor:'))throw new DOMException('Full','QuotaExceededError');
            return put.call(this,key,value);
        };
    }""")
    page.click("#recoverDraft")
    assert not page.evaluate("cvEditor.saveDraft()")
    assert "Lokale opslag vol" in page.locator("#saveState").inner_text()
    page.reload(wait_until="networkidle")
    pending_recovery(page)
    assert current(page)["hook"] == "Later draft in tab A"
    page.unroute("**" + route)
    page.click("#recoverDraft")
    UI["saved"](page, 9)
    assert doc(api, route, 9)["hook"] == "Later draft in tab A"
    no_conflict(page)


def lost_acknowledgement(page, api, route):
    committed = []

    def interrupt(intercept):
        if intercept.request.method != "PATCH":
            return intercept.continue_()
        committed.append(checked(intercept.fetch(max_redirects=0))["revision"])
        intercept.abort()

    page.route(HOST + route, interrupt)
    UI["edit_title"](page, "Saved before disconnect")
    failed(page)
    assert committed == [10]
    page.unroute(HOST + route)
    page.reload(wait_until="networkidle")
    pending_recovery(page)
    assert current(page)["hook"] == doc(api, route, 10)["hook"] == "Saved before disconnect"
    page.click("#recoverDraft")
    UI["saved"](page, 10)
    no_conflict(page)
    page.wait_for_function("cvVersionEditor.entry().undo.at(-1)?.revision===9")
    history = checked(api.get(route + "/versions"))
    assert history["revision"] == 10 and history["undo"][-1] == 9


def main():
    print("Isolated run", RUN, flush=True)
    assert OUT.resolve() == OUT and not OUT.exists()
    OUT.mkdir(parents=True)
    try:
        with sync_playwright() as pw:
            with session(pw) as (page, api):
                route = fixture(page, api)
                files = (OUT / "api" / "uploads").iterdir()
                original = {file: hashlib.sha256(file.read_bytes()).digest() for file in files if file.is_file()}
                assert len(original) >= 2
                last = interrupt_twice(page, api, route)
                print("Trim, split, reorder, failed autosave, reload and failed recovery verified.", flush=True)
            with session(pw) as (page, api):
                expected = recover_and_regenerate(page, api, route, last)
                print("Browser and server restart, local recovery, export and title regeneration verified.", flush=True)
            with session(pw) as (page, api):
                verify_history(page, api, route, *expected)
                separate_tabs(page, api, route)
                lost_acknowledgement(page, api, route)
            assert all(hashlib.sha256(path.read_bytes()).digest() == digest for path, digest in original.items())
        print("Undo/redo, sound intervals, decoded exports, competing drafts and lost acknowledgement verified.", flush=True)
    finally:
        assert OUT.resolve() == ROOT / "test-output" / RUN and OUT.name.startswith("editor-recovery-day27-")
        shutil.rmtree(OUT)


if __name__ == "__main__":
    main()
