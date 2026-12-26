"""One timed annotation on two reordered shots. Isolated browser, API and real render."""
import importlib.util
import subprocess
import time
from pathlib import Path

spec = importlib.util.spec_from_file_location('clock_ui', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 clip.layout='fit';
 clip.outputRatio='9:16';
 clip.segments=[{start:4,end:6},{start:1,end:3}];
 clip.speed=2;
 clip.hookEnabled=false;
 clip.hideCaptions=true;
"""


def render(page, clip):
    api = page.context.request
    current = fx.server_clip(page.context, clip)
    response = api.post(f"{fx.HOST}/api/clips/{clip}/preview", data={"revision": current["revision"]})
    assert response.status == 202, response.text()
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        latest = fx.server_clip(page.context, clip)
        proof = latest.get("preview") or {}
        if proof.get("revision") == current["revision"]:
            break
        page.wait_for_timeout(250)
    else:
        raise AssertionError(api.get(f"{fx.HOST}/api/state").json()["jobs"][:1])
    file = fx.FOLDER / 'api' / 'exports' / proof["file"]
    args = [str(fx.ROOT / 'data/tools/ffmpeg.exe'), '-v', 'error', '-threads', '1', '-i', str(file), '-an']
    for offset, expected in [(0.23, False), (.65, True), (1.1, True), (1.75, False)]:
        raw = subprocess.check_output(args + ['-ss', str(offset), '-frames:v', '1', '-vf',
                                            'scale=540:960,crop=540:180:0:110,format=rgb24', '-f', 'rawvideo', '-'])
        red = [(n//3 % 540, 110+n//1620) for n in range(0, len(raw), 3)
               if raw[n]>175 and raw[n] > raw[n+1] + 45 and raw[n] > raw[n+2] + 45]
        assert bool(red) == expected, (offset, len(red))
        if expected:
            assert len(red)>280
            print("Rendered colored pixels", offset, len(red))
            yield min(x for x, _ in red), min(y for _, y in red), max(x for x, _ in red), max(y for _, y in red)


def exercise(page, clip):
    fx.loaded(page, clip)
    page.evaluate("()=>{cvEditor.video.currentTime=5}")
    page.wait_for_function("() => !cvEditor.video.seeking && cvEditor.video.currentTime===5")
    control=fx.reveal(page, 'layers', '#cvLayerKind')
    control.select_option('text')
    page.locator('#cvLayerAdd').click()
    fx.saved(page, 2)
    assert 'voorbeeldtekst' in page.locator('#cvLayerSafety').text_content()
    for rev, (key, value) in enumerate([('text', '$12,000'), ('label', 'CHAT GUESS'), ('duration', '.8')], 3):
        field=page.locator(f'[data-layer-field="{key}"]').first
        field.fill(value)
        field.blur()
        fx.saved(page, rev)
    saved=fx.server_clip(page.context, clip)
    row=saved['layers'][0]
    assert (row['at'],row['duration'],row['label'],row['text'])==(.5,.8,'CHAT GUESS','$12,000'), row
    assert page.locator('#cvLayerSafety').text_content()==''
    assert page.locator('#cvLayerTrack [data-kind=text]').count()==2
    for action,revision in [('undo',6),('redo',7)]:
        page.evaluate('action=>cvEditor.restoreHistory(action)',action)
        fx.saved(page, revision)
    page.reload(wait_until='networkidle')
    fx.loaded(page,clip)
    assert fx.server_clip(page.context,clip)['layers']==[row]
    page.evaluate("()=>{cvEditor.video.currentTime=1.2}")
    page.wait_for_function("() => !cvEditor.video.seeking && cvEditor.video.currentTime===1.2")
    projected=page.evaluate("""()=>{
        cvEditor.drawFrame();
        const canvas=document.querySelector('#liveCanvas');
        const p=canvas.getContext('2d').getImageData(0,110,540,180).data;
        const x=[],y=[];
        for(let i=0;i<p.length;i+=4)if(p[i]>175&&p[i]>p[i+1]+45&&p[i]>p[i+2]+45){
            x.push(i/4%540);y.push(110+Math.floor(i/2160));
        }
        if(x.length<280)throw Error('Missing canvas explanation '+x.length);
        return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
    }""")
    seen=list(render(page, clip))
    print("Preview vs render",projected, seen)
    for bounds in seen:
        assert max(abs(a-b) for a,b in zip(bounds,projected))<=4, (bounds, projected)
    for width in [390,320]:
        page.set_viewport_size({"width":width,"height":875})
        field=fx.reveal(page,'layers','#cvLayerRows [data-layer-id]')
        field.click()
        page.wait_for_timeout(150)
        assert page.evaluate('()=> document.documentElement.scrollWidth <= innerWidth+1')
        assert page.locator('[data-layer-field=text]').input_value()=='$12,000'
    print('Annotation, history, reorder timing and mobile layout passed.')


if __name__ == "__main__":
    fx = clock.fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker) == 1
    fx.FIXTURE = fx.FIXTURE.replace(marker, SETUP + marker)
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
