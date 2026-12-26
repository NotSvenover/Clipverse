"""One local red insert, real browser + FFmpeg, no external video requests."""
import importlib.util
import subprocess
import time
from pathlib import Path

spec = importlib.util.spec_from_file_location('clock_ui', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 clip.layout='blur';
 clip.cutaway={id:'tenor:fixture',after:1.2,length:1.1,seek:0};
 clip.hideGroupShot=true;
 const red=path.join(folder,'uploads','red.mp4');
 await media.run(['-y','-f','lavfi','-i','color=red:size=160x90:rate=30','-t','1.5','-threads','1','-c:v','libx264',red],undefined,undefined,undefined,undefined,true);
 require('./lib/reaction-search').resolve=id=>id==='tenor:fixture'?red:undefined;
"""


def render(page, clip, want_insert=True):
    api = page.context.request
    current = fx.server_clip(page.context, clip)
    response = api.post(f"{fx.HOST}/api/clips/{clip}/preview", data={"revision": current["revision"]})
    assert response.status == 202, response.text()
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline:
        latest = fx.server_clip(page.context, clip)
        proof = latest.get("preview") or {}
        if proof.get("revision") == current["revision"]:
            break
        page.wait_for_timeout(250)
    else:
        raise AssertionError(api.get(f"{fx.HOST}/api/state").json()["jobs"][:1])
    messages = [w for w in proof["warnings"] if "tussenbeeld" in w.lower()]
    assert bool(messages) != want_insert, messages
    # Compare every decoded video frame. Verify a red square actually appears
    # inside the reaction and disappears when the automatic cue is removed.
    file = fx.FOLDER / 'api' / 'exports' / proof["file"]
    args = [str(fx.ROOT / 'data/tools/ffmpeg.exe'), '-v', 'error', '-threads', '1', '-i', str(file), '-an']
    digest = subprocess.check_output(args + ['-f', 'hash', '-hash', 'sha256', '-'])
    rgb = subprocess.check_output(args + ['-ss', '2.9', '-frames:v', '1', '-vf', 'crop=64:64,scale=1:1,format=rgb24', '-f', 'rawvideo', '-'])
    assert len(rgb) == 3 and (rgb[0] > 220 and max(rgb[1:]) < 32) == want_insert, (rgb, messages)
    return digest


def exercise(page, clip):
    fx.loaded(page, clip)
    def timing():
        return page.locator('#cvLayerReactionTime').text_content()
    first = timing()
    assert '2.34 tot 3.44' in first, first
    digest = render(page, clip)
    page.evaluate("()=>{cvEditor.video.currentTime=2.2}")
    page.wait_for_function("() => !cvEditor.video.seeking && cvEditor.video.currentTime===2.2")
    page.locator('#splitEdit').evaluate('el=>el.click()')
    fx.saved(page, 2)
    assert timing() == first
    assert len(fx.server_clip(page.context, clip)['segments']) == 2
    assert render(page, clip) == digest
    for action, revision in [('undo', 3), ('redo', 4)]:
        page.evaluate('action=>cvEditor.restoreHistory(action)', action)
        fx.saved(page, revision)
        assert timing() == first
    page.reload(wait_until='networkidle')
    fx.loaded(page, clip)
    fx.saved(page, 4)
    assert timing() == first
    assert render(page, clip) == digest
    page.evaluate("""() => cvEditor.editDoc(doc=>{
        doc.segments=[{start:1,end:1.5},{start:2.5,end:6}];
    })""")
    fx.saved(page, 5)
    assert "ingekort" in timing(), timing()
    render(page, clip, False)
    print("Matching frames before and after the marker and reload. Trimmed trigger warns and omits the insert.")
    # An attached reference profile must not silently switch to a wide fit.
    page.evaluate("""() => {
        localStorage.setItem("cv.profiles.1",JSON.stringify([{
            name:'Wide',settings:{contrast:1.04},samples:[{aspect:'16:9'}]
        }]));
        cvEditor.editDoc(doc=>{doc.locks.camera=true});
    }""")
    fx.saved(page, 6)
    page.reload(wait_until="networkidle")
    fx.loaded(page, clip)
    assert page.locator("#profiles").input_value() == "Wide"
    page.evaluate("""()=>{
        document.querySelector('#matchRatio').checked=true;
        document.querySelector('#applyStyle').click();
    }""")
    fx.saved(page, 7)
    assert 'blijft gelijk' in page.locator('#styleMessage').text_content()
    doc = fx.server_clip(page.context, clip)
    assert doc['outputRatio'] == '9:16' and doc['layout'] == 'blur' and doc['contrast'] > 1, doc
    print("Color applied without overriding the protected ratio or frame.")


if __name__ == "__main__":
    fx = clock.fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker) == 1
    fx.FIXTURE = fx.FIXTURE.replace(marker, SETUP + marker)
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
