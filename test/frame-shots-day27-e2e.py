"""Opt-in headless Edge check. Uses generated footage, isolated SQLite and CPU FFmpeg."""
from pathlib import Path
import runpy
import shutil


dpi = runpy.run_path(str(Path(__file__).with_name("frame-dpi-e2e.py")))
fx = dpi["fx"]
persist, seek, drag = dpi["persist"], dpi["seek"], dpi["drag"]

SETUP = """
 const F=require('./public/framing'),initial=F.initialLayers({layout:'blur'},16/9);
 const shot=(start,end,sx)=>({start,end,gameplay:F.layer({...initial.gameplay,sx,sw:.32})});
 Object.assign(clip,{layout:'blur',preset:'viral-streamer',outputRatio:'9:16',
  hookEnabled:false,titleMode:'none',captions:[],hideCaptions:true,normalizeAudio:false,
  start:.5,end:6.5,segments:[{start:.5,end:6.5}],
  frameLayers:{layout:'blur',origin:'blur',initial,...initial,shots:[shot(1.5,2.75,.34),shot(3.75,5,.31)]}});
"""
TIMES = [1, 2.125, 3.25, 4.375, 5.75]


def frames(page):
    return page.evaluate("list=>list.map(t=>clipFraming.layersAt(cvEditor.activeDraft().frameLayers,t))", TIMES)


def assert_only(before, after, index):
    changed = [i for i in range(len(TIMES)) if before[i] != after[i]]
    assert changed == [index], changed


def show(page, i, button=None):
    if button:
        page.click("#frame" + button)
    else:
        page.select_option("#frameShot", str(i))
    page.wait_for_function("""([at, i]) => {
        const video=cvEditor.video;
        return !video.seeking && video.readyState>=2 && video.paused &&
               Math.abs(video.currentTime-at)<.001 && document.querySelector('#frameShot').selectedIndex===i;
    }""", arg=[TIMES[i], i])
    assert page.locator("#frameScope").input_value() == "part"


def numeric(page, key, value):
    field = fx.reveal(page, "frame", f'[data-frame-field="{key}"]')
    field.fill(str(value))
    field.blur()


def exercise(page, clip):
    fx.loaded(page, clip)
    seek(page, TIMES[1])
    assert page.locator("#frameControls").get_attribute("open") is not None
    assert page.locator("#frameScope").input_value() == "part"
    assert page.locator("#frameAction").input_value() == "pan"
    assert page.locator("#frameShot option").count() == 5
    initial = frames(page)
    # First gesture, no prior layer or scope selection.
    drag(page, initial[1]["gameplay"], 100, 0)
    first = frames(page)
    assert_only(initial, first, 1)
    assert first[1]["gameplay"]["sx"] < initial[1]["gameplay"]["sx"]
    persist(page, clip)

    show(page, 2, "Next")
    assert page.locator("#frameAction").input_value() == "move"
    assert page.locator("#frameReset").is_disabled()
    assert page.locator('[data-frame-field="h"]').input_value() == "608"
    numeric(page, "y", "720")
    assert_only(first, frames(page), 2)
    assert frames(page)[2]["gameplay"]["y"] == 720
    page.click("#frameReset")
    assert frames(page) == first
    drag(page, first[2]["gameplay"], 0, 100)
    wide = frames(page)
    assert_only(first, wide, 2)
    assert 750 <= wide[2]["gameplay"]["y"] <= 760
    assert page.locator("#frameShot option").count() == 5
    persist(page, clip)

    show(page, 3, "Next")
    page.locator("#liveCanvas").press("ArrowRight")
    keyboard = frames(page)
    assert_only(wide, keyboard, 3)
    assert keyboard[3]["gameplay"]["sx"] < wide[3]["gameplay"]["sx"]
    numeric(page, "sx", "27")
    manual = frames(page)
    assert_only(keyboard, manual, 3)
    assert manual[3]["gameplay"]["sx"] == .27
    page.click("#frameFit")
    assert_only(manual, frames(page), 3)
    page.click("#frameFit")
    assert frames(page) == manual
    page.click("[data-frame-layer=camera]")
    page.click("#frameHide")
    assert_only(manual, frames(page), 3)
    page.click("#frameReset")
    assert frames(page) == manual
    page.click("[data-frame-layer=gameplay]")
    saved = persist(page, clip)

    assert page.locator("#frameRestore").inner_text() == "Herstel dit shot"
    page.click("#frameRestore")
    reset = frames(page)
    assert_only(manual, reset, 3)
    assert reset[3] == initial[0]
    assert page.locator("#frameShot option").count() == 5
    revision = persist(page, clip)["revision"]
    assert revision == saved["revision"] + 1
    page.reload(wait_until="networkidle")
    page.wait_for_function("cvEditor.activeDraft() && cvEditor.video.readyState>=2")
    show(page, 3)
    assert frames(page) == reset
    page.click("#undoEdit")
    fx.saved(page, revision+1)
    assert frames(page) == manual
    assert page.locator("#frameShot").input_value() == "3"
    page.click("#redoEdit")
    fx.saved(page, revision+2)
    assert frames(page) == reset
    page.click("#undoEdit")
    fx.saved(page, revision+3)
    show(page, 2, "Prev")
    show(page, 0)
    assert page.locator("#framePrev").is_disabled()
    show(page, 4)
    assert page.locator("#frameNext").is_disabled()
    show(page, 1)
    for width in [360, 768, 1420]:
        page.set_viewport_size(dict(width=width, height=920))
        assert page.locator("#frameShots").evaluate("n=>n.clientWidth>0 && n.scrollWidth<=n.clientWidth+1"), width

    fx.panel(page)
    fx.select_part(page, "gameplay")
    page.click("#versionLock")
    fx.saved(page, revision+4)
    page.click("#versionClose")
    show(page, 3)
    assert page.locator("#frameReset").is_disabled() and page.locator("#frameRestore").is_disabled()
    drag(page, manual[3]["gameplay"], 66, 0)
    page.locator("#liveCanvas").press("ArrowLeft")
    assert frames(page) == manual
    assert persist(page, clip)["revision"] == revision+4
    page.click("#undoEdit")
    fx.saved(page, revision+5)
    page.select_option("#frameScope", "all")
    assert page.locator("#frameRestore").inner_text() == "Herstel hele indeling"
    page.click("#frameRestore")
    assert persist(page, clip)["frameLayers"] is None
    page.click("#undoEdit")
    fx.saved(page, revision+7)
    assert frames(page) == manual
    assert page.locator("#frameScope").input_value() == "part"
    assert not page.locator("#frameShots").is_hidden()
    print("First pan, wide movement, keyboard, fields, visibility, reset, undo, redo, locks and reload passed.", flush=True)


def reordered(page, base):
    api = page.context.request
    duplicate = dpi["duplicate"](api, base)
    clip = dpi["patch"](api, duplicate, segments=[dict(start=3.75, end=6.5), dict(start=.5, end=3.5)],
                        speed=1.5)["id"]
    page.goto("about:blank")
    fx.loaded(page, clip)
    page.wait_for_function("id=>cvEditor.currentClip()?.id===id && cvEditor.video.readyState>=2", arg=clip)
    seek(page, 4.375)
    before = frames(page)
    assert page.locator("#frameShot").input_value() == "0"
    assert page.locator("#frameScope").input_value() == "part"
    # Two presses before the decoder can finish seeking should advance twice.
    page.evaluate("()=>{const b=document.querySelector('#frameNext');b.click();b.click()}")
    page.wait_for_function("!cvEditor.video.seeking && Math.abs(cvEditor.video.currentTime-1)<.001")
    assert page.locator("#frameShot").input_value() == "2"
    page.select_option("#frameShot", "0")
    page.wait_for_function("!cvEditor.video.seeking && Math.abs(cvEditor.video.currentTime-4.375)<.001")
    page.select_option("#frameScope", "segment")
    assert page.locator("#frameRestore").inner_text() == "Herstel dit stuk"
    numeric(page, "sw", "25")
    after = frames(page)
    assert after[:3] == before[:3]
    assert after[3]["gameplay"]["sw"] == after[4]["gameplay"]["sw"] == .25
    assert page.locator("#frameShot option").count() == 4
    revision = persist(page, clip)["revision"]
    page.click("#undoEdit")
    fx.saved(page, revision+1)
    assert frames(page) == before
    assert page.locator("#frameShot option").count() == 5
    print("Reordered segments, rapid shots, segment-only changes and structure after undo passed.", flush=True)


def compare_source(page, base):
    clip = dpi["duplicate"](page.context.request, base)["id"]
    page.goto("about:blank")
    fx.loaded(page, clip)
    page.wait_for_function("id=>cvEditor.currentClip()?.id===id && cvEditor.video.readyState>=2", arg=clip)
    seek(page, TIMES[0])
    initial = frames(page)
    panel, note = page.locator("#frameControls"), page.locator("#frameNotice")
    source = page.locator('#previewModes [data-mode="source"]')
    edit = page.locator('#previewModes [data-mode="edit"]')
    camera = page.locator('[data-frame-layer="camera"]')
    numeric(page, "sh", "67")
    assert note.inner_text() == "Buiten beeld · onder 33%"
    numeric(page, "sy", "10")
    assert note.inner_text() == "Buiten beeld · boven 10%, onder 23%"
    page.click("#frameFit")
    # Filling the portrait canvas trims the sides further than the input values.
    assert "links 39,4%, rechts 39,4%" in note.inner_text()
    page.click("#frameFit")
    cropped = frames(page)
    assert_only(initial, cropped, 0)
    camera.click()
    page.select_option("#frameScope", "all")
    source.click()
    assert not panel.evaluate("p=>p.open")
    edit.click()
    assert panel.evaluate("p=>p.open")
    assert camera.get_attribute("aria-pressed") == "true"
    assert page.locator("#frameScope").input_value() == "all"
    page.click('[data-frame-layer="gameplay"]')
    page.select_option("#frameScope", "part")
    source.click()
    edit.click()
    assert page.locator("#frameScope").input_value() == "part"
    assert page.locator("#frameGroup").is_visible()
    assert abs(page.evaluate("cvEditor.video.currentTime")-TIMES[0]) < .001
    assert frames(page) == cropped
    page.click("#frameGroup")
    assert frames(page) == initial
    assert "Buiten beeld" not in note.inner_text()
    persist(page, clip)
    panel.locator(":scope > summary").click()
    source.click()
    edit.click()
    assert not panel.evaluate("p=>p.open")
    panel.locator(":scope > summary").click()
    camera.click()
    source.click()
    page.evaluate("id=>studioOpen(id)", base)
    page.wait_for_function("id=>cvEditor.currentClip()?.id===id && cvEditor.video.readyState>=2 && !cvEditor.video.seeking", arg=base)
    seek(page, TIMES[0])
    assert camera.get_attribute("aria-pressed") == "false"
    camera.click()
    page.select_option("#frameScope", "all")
    source.click()
    page.reload(wait_until="networkidle")
    page.wait_for_function("cvEditor.activeDraft() && cvEditor.video.readyState>=2")
    seek(page, TIMES[0])
    assert camera.get_attribute("aria-pressed") == "false"
    assert page.locator("#frameScope").input_value() == "part"
    print("Source comparison, crop margins, group recovery and selection isolation passed.", flush=True)


def run_browser(clip):
    with fx.sync_playwright() as runtime:
        browser = runtime.chromium.launch(channel="msedge", headless=True,
                    args=["--disable-gpu", "--disable-background-networking", "--mute-audio"])
        try:
            context = browser.new_context(viewport=dict(width=1420,height=920), device_scale_factor=1.25)
            context.set_default_timeout(10000)
            context.route("**/*", lambda route: route.continue_()
                          if route.request.url.startswith(fx.HOST + "/") else route.abort())
            errors = []
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            exercise(page, clip)
            reordered(page, clip)
            compare_source(page, clip)
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    parent = (fx.ROOT / "test-output").resolve()
    assert fx.FOLDER.resolve() == parent / fx.RUN and not fx.FOLDER.exists()
    fx.FIXTURE = fx.FIXTURE.replace("const sourceId=", dpi["GUARDS"] + "const sourceId=")
    fx.FIXTURE = fx.FIXTURE.replace("store.run(id,'clip'", SETUP + "store.run(id,'clip'")
    fx.run_browser = run_browser
    try:
        fx.main()
    finally:
        if fx.FOLDER.exists():
            assert fx.FOLDER.resolve() == parent / fx.RUN
            shutil.rmtree(fx.FOLDER)
