"""Timed annotation and independent replay speed across two reordered shots."""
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


def replay_speed(page, clip, annotation):
    page.set_viewport_size({"width": 1420, "height": 940})
    page.evaluate("() => cvEditor.seek(5)")
    page.wait_for_function("() => !cvEditor.video.seeking && cvEditor.video.currentTime===5")
    fx.reveal(page, 'layers', '#cvLayerKind').select_option('replay')
    page.click('#cvLayerAdd')
    fx.saved(page, 8)
    rate = page.locator('#cvLayerEdit [data-layer-field=rate]')
    seek = page.locator('#cvLayerEdit [data-layer-field=seek]')
    assert rate.input_value() == '1'
    rate.select_option('0.5')
    fx.saved(page, 9)
    # 1.2 output seconds consume 0.6 seconds of the seven-second recording.
    seek.fill('6.35')
    seek.blur()
    fx.saved(page, 10)
    rate.select_option('2')
    assert rate.input_value() == '0.5'
    assert 'te vroeg' in page.locator('#cvLayerMessage').text_content()
    seek.fill('6.8')
    seek.blur()
    assert seek.input_value() == '6.35'
    assert 'Verkort' in page.locator('#cvLayerMessage').text_content()
    assert page.evaluate('() => !cvVersionEditor.entry().dirty && !cvVersionEditor.entry().pending')
    seek.fill('0.6')
    seek.blur()
    fx.saved(page, 11)
    rows = fx.server_clip(page.context, clip)['layers']
    replay = rows[1]
    assert rows[0] == annotation and 'rate' not in annotation
    assert (replay['at'], replay['duration'], replay['rate'], replay['seek']) == (.5, 1.2, .5, .6), replay
    page.reload(wait_until='networkidle')
    fx.loaded(page, clip)
    fx.reveal(page, 'layers', f'#cvLayerRows [data-layer-id="{replay["id"]}"]').click()
    assert rate.input_value() == '0.5' and seek.input_value() == '0.6'
    assert page.evaluate('() => cvEditor.activeDraft().layers') == rows
    assert page.locator('#cvLayerTrack [data-kind=replay]').count() == 2
    # Source time 1.4 in the second shot is 1.2 on the 2x montage clock.
    # The picture must read 0.6 + (1.2 - 0.5) * 0.5 = 0.95 in the original.
    page.evaluate('() => cvEditor.seek(1.4)')
    page.wait_for_function('() => !cvEditor.video.seeking && cvEditor.video.currentTime===1.4')
    player = page.wait_for_function("""() => {
        const ctx=cvEditor.canvas.getContext('2d'), draw=ctx.drawImage;
        let replay;
        ctx.drawImage=function(image,...args){
            if(image instanceof HTMLVideoElement && image!==cvEditor.video)replay=image;
            return draw.call(this,image,...args);
        };
        try{cvEditor.drawFrame()}finally{delete ctx.drawImage}
        return replay && !replay.seeking && replay;
    }""")
    assert abs(player.evaluate('el => el.currentTime') - .95) < .02
    rates = player.evaluate("""async el => {
        const video=cvEditor.video;
        await video.play();
        try{cvEditor.drawFrame();return [video.playbackRate,el.playbackRate]}
        finally{video.pause();cvEditor.drawFrame()}
    }""")
    assert rates == [2, .5], rates
    print('Replay persisted, rejected overruns and followed the independent 0.5x source clock.')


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
    assert row['keepClear'] is True
    assert page.locator('#cvLayerTrack [data-kind=text]').count()==2
    panel=page.locator('#showSafe')
    canvas=page.locator('#liveCanvas')
    ref=canvas.evaluate('e=>e.toDataURL()')
    for kind,visible,hidden in [('feed','.cvMockFeed','.cvMockSearch'),('search','.cvMockSearch','.cvMockFeed')]:
        panel.select_option(kind)
        el=page.locator(visible)
        assert el.is_visible() and not page.locator(hidden).is_visible()
        toolbar=el.bounding_box()
        margin=page.locator('#safeGuide').bounding_box()
        assert toolbar['y']+toolbar['height'] < margin['y'], (toolbar,margin)
        assert canvas.evaluate('e=>e.toDataURL()') == ref
    panel.select_option('off')
    assert not page.locator('#safeGuide').is_visible()
    assert not page.locator('#cvPlatformGuide').is_visible()
    panel.select_option('guides')
    assert fx.server_clip(page.context,clip)['revision']==saved['revision']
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
    replay_speed(page, clip, row)


if __name__ == "__main__":
    fx = clock.fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker) == 1
    fx.FIXTURE = fx.FIXTURE.replace(marker, SETUP + marker)
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
