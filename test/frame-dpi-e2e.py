"""Test protected camera edits, shot output and fitted layer hit boxes in isolated headless Edge."""
import argparse
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import time

spec = importlib.util.spec_from_file_location('clock', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)
fx = clock.fixture_module()

# Two independent source crops, a cut out of source order and a gap in between.
SETUP = """
 const {layer}=require('./public/framing');
 const camera=layer({x:80,y:80,w:640,h:520,sx:.05,sy:.10,sw:.40,sh:.8});
 const gameplay=layer({x:100,y:940,w:780,h:760,sx:.55,sy:.10,sw:.40,sh:.8});
 const initial={camera,gameplay,background:'black'};
 Object.assign(clip,{layout:'camera',outputRatio:'9:16',hookEnabled:false,titleMode:'off',captions:[],
  hideCaptions:true,normalizeAudio:false,start:1,end:5.5,segments:[{start:4,end:5.5},{start:1,end:2.5}],
  speed:1,frameLayers:{...initial,initial,layout:'camera',shots:[]}});
"""

GUARDS = """
 const check=require('node:assert/strict');
 check.equal(process.env.CLIPVERSE_CPU_ONLY,'1');
 check.equal(media.scratchDirectory(),path.join(folder,'tmp'));
 check.equal(path.relative(path.join(folder,'clipverse.sqlite'),db.prepare('PRAGMA database_list').get().file),'');
 require('node:os').setPriority(0,require('node:os').constants.priority.PRIORITY_BELOW_NORMAL);
 media.configure({threads:()=>1,mode:()=>'eco'});
"""


def seek(page, at):
    page.evaluate("t=>{cvEditor.video.pause();cvEditor.seek(t)}", at)
    page.wait_for_function("t=>!cvEditor.video.seeking && cvEditor.video.readyState>=2 && Math.abs(cvEditor.video.currentTime-t)<.01", arg=at)
    page.evaluate("cvEditor.drawFrame()")


def scene(page):
    return page.evaluate("clipFraming.layersAt(cvEditor.activeDraft().frameLayers,cvEditor.video.currentTime)")


def persist(page, clip):
    assert page.evaluate("cvEditor.saveDraft()")
    saved = fx.server_clip(page.context, clip)
    assert saved["frameLayers"] == page.evaluate("cvEditor.activeDraft().frameLayers")
    return saved


def drag(page, layer, dx, dy, corner=False):
    rect = page.locator('#liveCanvas').bounding_box()
    scale = min(rect['width']/1080, rect['height']/1920)
    def point(axis, side, extent):
        start = layer[axis]+(layer[side]-5 if corner else layer[side]/2)
        return rect[axis]+rect[extent]/2+(start-(540 if axis == 'x' else 960))*scale
    x, y = point('x', 'w', 'width'), point('y', 'h', 'height')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+dx*scale, y+dy*scale, steps=4)
    page.mouse.up()


def adjust(page, key, dx, dy, corner=False):
    before = scene(page)
    drag(page, before[key], dx, dy, corner)
    after = scene(page)
    assert page.locator('[data-frame-layer][aria-pressed=true]').get_attribute('data-frame-layer') == key
    alt = 'camera' if key == 'gameplay' else 'gameplay'
    assert before[alt] == after[alt]
    changed = ('w', 'h') if corner else ('x', 'y')
    for prop, delta in zip(changed, (dx, dy)):
        assert abs(after[key][prop]-before[key][prop]-delta) <= 4, (key, prop, before, after)
    assert all(value == before[key][k] for k, value in after[key].items() if k not in changed)
    return after


def sample(page):
    return page.evaluate("""() => {
        const c=cvEditor.canvas.getContext('2d');
        return [[150,300],[400,330],[150,1200],[530,1200]].map(([x,y])=>[...c.getImageData(x/2,y/2,1,1).data].slice(0,3));
    }""")


def classify(samples):
    return [''.join(code for code,value in zip('RGB',rgb) if value > 150) or '-' for rgb in samples]


def export(page, clip, saved, expected):
    url = fx.HOST+'/api/clips/'+clip
    api = page.context.request
    job = api.post(url+'/export', data={'revision': saved['revision']})
    assert job.status == 202, job.text()
    identifier = job.json()['id']
    deadline = time.monotonic()+35
    while time.monotonic() < deadline:
        state = api.get(fx.HOST+'/api/state').json()
        current = next(j for j in state['jobs'] if j['id'] == identifier)
        assert current['status'] in ['queued', 'running', 'done'], current
        if current['status'] == 'done':
            break
        page.wait_for_timeout(160)
    else:
        raise AssertionError('The fixture export did not finish in time')
    latest = next(c for c in state['clips'] if c['id'] == clip)
    assert latest['locks'] == saved['locks'] and latest['frameLayers'] == saved['frameLayers']
    result = latest['export']
    assert result['encoder'] == 'libx264' and result['revision'] == saved['revision']
    assert (result['media']['width'], result['media']['height']) == (720, 1280)
    assert abs(result['media']['duration']-3/saved['speed']) < .12
    folder = fx.FOLDER/'api'/'exports'
    file = (folder/result['file']).resolve()
    assert file.parent == folder.resolve()
    raw = subprocess.check_output([str(fx.ROOT/'data/tools/ffmpeg.exe'), '-v', 'error', '-threads', '1',
        '-i', str(file), '-an', '-filter_threads', '1', '-vf', 'scale=108:192,format=rgb24', '-f', 'rawvideo', '-'],
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    stride = 108*192*3
    assert len(raw) % stride == 0
    count = len(raw)//stride
    # montage-clock maps a source below 25 fps to the 30 fps delivery clock.
    assert result['media']['fps'] == 30, result['media']
    assert count == round(3*30/saved['speed']), count
    for n in range(count):
        pos = [n*stride+(108*y+x)*3 for x, y in [(15,30), (40,33), (15,120), (53,120)]]
        colors = classify([raw[i:i+3] for i in pos])
        assert colors == expected[int(n >= count/2)], (n, colors, expected)
    return count


def exercise(page, clip, factor, speed):
    fx.loaded(page, clip)
    assert page.evaluate("devicePixelRatio") == factor
    fx.reveal(page, 'output', '#finish-speed').select_option(str(speed))
    assert persist(page, clip)['speed'] == speed
    assert page.evaluate('cvEditor.video.playbackRate') == speed
    seek(page, 4.5)
    fx.reveal(page, 'frame', '#frameScope').select_option('part')
    before = scene(page)
    adjust(page, 'camera', 190, 120)
    first = adjust(page, 'camera', -90, -60, True)
    page.locator('#liveCanvas').press('ArrowRight')
    assert scene(page)['camera']['x'] == first['camera']['x']+2
    first = scene(page)
    persist(page, clip)
    seek(page, 1.5)
    assert scene(page) == before
    second = adjust(page, 'gameplay', 130, -110)
    page.click('#frameHide')
    assert scene(page)['gameplay']['hidden']
    page.click('[data-frame-layer=camera]')
    assert page.locator('#frameHide').is_disabled()
    page.click('[data-frame-layer=gameplay]')
    page.click('#frameHide')
    assert scene(page) == second
    saved = persist(page, clip)
    assert [(s['start'],s['end']) for s in saved['frameLayers']['shots']] == [(1,2.5),(4,5.5)]
    fx.panel(page)
    fx.select_part(page, 'camera')
    page.click('#versionLock')
    fx.saved(page, saved['revision']+1)
    page.wait_for_selector('#versionPart:enabled')
    assert page.locator('#versionRestore').is_disabled()
    fx.select_part(page, 'gameplay')
    page.select_option('#versionChoice', '1')
    page.wait_for_selector('#versionRestore:enabled')
    page.click('#versionRestore')
    fx.saved(page, saved['revision']+2)
    restored = fx.server_clip(page.context, clip)
    assert restored['locks'] == {'camera': True} and restored['speed'] == speed
    seek(page, 4.5)
    assert scene(page) == first
    seek(page, 1.5)
    assert scene(page) == before
    page.click('#undoEdit')
    fx.saved(page, saved['revision']+3)
    undo = fx.server_clip(page.context, clip)
    assert undo['frameLayers'] == saved['frameLayers'] and undo['locks'] == {'camera': True}
    page.reload(wait_until='networkidle')
    page.wait_for_function("() => window.cvEditor?.activeDraft()?.locks?.camera && cvEditor.video.readyState>=2")
    seek(page, 4.5)
    assert scene(page) == first
    fx.reveal(page, 'frame', '#frameScope').select_option('part')
    layout = page.locator('[data-setting=layout]')
    assert layout.is_disabled() and layout.input_value() == 'camera'
    drag(page, first['camera'], 64, 64)
    page.locator('#liveCanvas').press('ArrowRight')
    assert scene(page) == first and page.locator('#frameHide').is_disabled()
    expected = [classify(sample(page))]
    seek(page, 1.5)
    assert scene(page) == second
    page.click('[data-frame-layer=gameplay]')
    assert page.locator('#frameHide').is_enabled()
    expected.append(classify(sample(page)))
    assert expected == [['-', 'RG', 'GB', 'GB'], ['R', 'R', '-', 'B']], expected
    saved = persist(page, clip)
    assert saved['locks']=={'camera': True}
    frames = export(page, clip, saved, expected)
    fx.panel(page)
    fx.select_part(page, 'camera')
    page.click('#versionLock')
    fx.saved(page, saved['revision']+1)
    page.click('#versionClose')
    assert layout.is_enabled()
    layout.select_option('fit')
    assert persist(page, clip)['layout'] == 'fit'
    print(f'{factor=}, {speed=}, {frames} decoded frames, 4 probes per frame, both layer positions and camera lock passed.', flush=True)


def duplicate(api, base):
    response = api.post(fx.HOST+'/api/clips/'+base+'/duplicate', data={})
    assert response.status == 201, response.text()
    return response.json()


def patch(api, clip, **changes):
    response = api.patch(fx.HOST+'/api/clips/'+clip['id'], data={**clip, **changes})
    assert response.status == 200, response.text()
    return response.json()


def check_protected_patch(context, base):
    api = context.request
    failures = []

    def rejected(clip, changes):
        response = api.patch(fx.HOST+'/api/clips/'+clip['id'], data={**clip, **changes})
        if response.status != 409 or 'Ontgrendel' not in response.json().get('error', ''):
            failures.append((changes, response.status))
            return
        current = fx.server_clip(context, clip['id'])
        for field in ['revision', 'layout', 'locks', 'frameLayers', 'tracking', 'stageTrack']:
            assert current.get(field) == clip.get(field), field

    locked = patch(api, duplicate(api, base), locks={'camera':True})
    rejected(locked, {'layout':'fit'})
    if not failures:
        assert patch(api, locked, layout='fit', locks={})['layout'] == 'fit'
    points = {'interval':.5, 'points':[.4]*6}
    track = patch(api, duplicate(api, base), layout='track', frameLayers=None,
                  stageTrack=points, locks={'camera':True})
    # Older drafts may omit an empty cuts array or use a different key order.
    track = patch(api, track, stageTrack=points, review='approved')
    assert track['stageTrack']['points'] == points['points']
    rejected(track, {'speed':1.5})
    rejected(track, {'stageTrack':None})
    replacement = {'interval':.5, 'points':[.6]*6}
    rejected(track, {'stageTrack':replacement})
    if not failures:
        rejected(track, {'stageTrack':{**points, 'cuts':[2]}})
        assert patch(api, track, locks={}, stageTrack=replacement)['stageTrack']['points'] == replacement['points']
    assert not failures, failures
    print('Locked camera PATCH rejected destructive changes. Unchanged paths and explicit unlocks passed.', flush=True)


def check_overlap(page, base, factor):
    api = page.context.request
    copy = duplicate(api, base)
    frame = copy['frameLayers']
    for layers in (frame,frame['initial']):
        layers['gameplay'].update(x=0,y=0,w=1080,h=1920)
        layers['camera'].update(fit=True, sw=.15)
    clip = patch(api, copy, frameLayers=frame)['id']
    # A same-hash navigation would keep the previous clip list until the next poll.
    page.goto('about:blank')
    fx.loaded(page, clip)
    page.wait_for_function('id=>cvEditor.currentClip()?.id===id && cvEditor.video.readyState>=2', arg=clip)
    seek(page, 4.5)
    fx.reveal(page, 'frame', '#frameScope').select_option('part')
    assert page.evaluate('devicePixelRatio') == factor
    bounds = page.locator('#liveCanvas').bounding_box()
    scale = min(bounds['width']/1080, bounds['height']/1920)
    failures = []
    # The fitted yellow camera is x=314..488. Its transparent margins show the cyan gameplay.
    for x, y, color, expected in [(300,1200,'GB','gameplay'), (150,300,'GB','gameplay'),
                                  (400,300,'RG','camera'), (150,300,'GB','gameplay')]:
        rgb = page.evaluate("""([x,y]) => [...cvEditor.canvas.getContext('2d')
            .getImageData(x/2,y/2,1,1).data.slice(0,3)]""", [x,y])
        assert classify([rgb]) == [color], rgb
        page.mouse.click(bounds['x']+bounds['width']/2+(x-540)*scale,
                         bounds['y']+bounds['height']/2+(y-960)*scale)
        actual = page.locator('[data-frame-layer][aria-pressed=true]').get_attribute('data-frame-layer')
        print(f'{factor=}, ({x},{y}) shows {rgb}, expected {expected}, selected {actual}', flush=True)
        if actual != expected:
            failures.append((factor, x, y, expected, actual))
    return failures


def check_legacy_choices(page, base):
    api = page.context.request
    saved = patch(api, duplicate(api,base), frameLayers=None, locks={'camera':True})
    clip = saved['id']
    page.goto('about:blank')
    fx.loaded(page, clip)
    page.wait_for_function('id=>cvEditor.currentClip()?.id===id && cvEditor.video.readyState>=2', arg=clip)
    group = fx.reveal(page, 'frame', '[data-side=group]')
    assert group.is_visible() and group.is_disabled()
    fx.panel(page)
    fx.select_part(page, 'camera')
    page.click('#versionLock')
    fx.saved(page, saved['revision']+1)
    page.click('#versionClose')
    group.click()
    assert persist(page, clip)['layout'] == 'blur'
    print('Legacy group controls remained locked until an explicit camera unlock.', flush=True)


def run_browser(base):
    failures = []
    with fx.sync_playwright() as runtime:
        browser = runtime.chromium.launch(channel='msedge', headless=True,
            args=['--disable-background-networking', '--disable-gpu', '--mute-audio'])
        try:
            for factor,speed in [(1.25,1.5),(1.5,2)]:
                context = browser.new_context(viewport={'width':1420,'height':940}, device_scale_factor=factor,
                    service_workers='block')
                context.set_default_timeout(6500)
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(fx.HOST+'/') else route.abort())
                page = context.new_page()
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                if not args.overlap:
                    if factor == 1.25:
                        check_protected_patch(context, base)
                    exercise(page, duplicate(context.request, base)['id'], factor, speed)
                failures.extend(check_overlap(page, base, factor))
                if not args.overlap and factor == 1.25:
                    check_legacy_choices(page, base)
                assert not errors, errors
                context.close()
        finally:
            browser.close()
    assert not failures, failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--overlap', action='store_true', help='Only test selection through fitted camera margins')
    args = parser.parse_args()
    parent = (fx.ROOT/'test-output').resolve()
    assert fx.FOLDER.resolve().parent == parent and fx.FOLDER.name == fx.RUN and not fx.FOLDER.exists()
    source = "color=red:s=320x180:r=12,drawbox=x=160:y=0:w=160:h=180:color=blue:t=fill," \
             "drawbox=x=0:y=0:w=160:h=180:color=yellow:t=fill:enable=gte(t\\,3)," \
             "drawbox=x=160:y=0:w=160:h=180:color=cyan:t=fill:enable=gte(t\\,3)"
    for marker, replacement in [
        ("const sourceId=", GUARDS+"const sourceId="),
        ("testsrc2=size=320x180:rate=15", source.replace('\\', '\\\\')),
        ("store.run(id,'clip'", SETUP+"store.run(id,'clip'")
    ]:
        assert fx.FIXTURE.count(marker) == 1
        fx.FIXTURE = fx.FIXTURE.replace(marker, replacement)
    fx.run_browser = run_browser
    try:
        fx.main()
    finally:
        if fx.FOLDER.exists():
            assert fx.FOLDER.resolve() == parent/fx.RUN
            shutil.rmtree(fx.FOLDER)
