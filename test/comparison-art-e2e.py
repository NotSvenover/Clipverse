"""Local-only comparison edit, history, layer gates and real CPU preview encode."""
import base64
import importlib.util
from pathlib import Path
import subprocess
import time

spec = importlib.util.spec_from_file_location('clock', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 Object.assign(clip,{layout:'fit',outputRatio:'9:16',hookEnabled:false,captionStyle:'claugh',
  captionFlow:'focus',wordsPerGroup:1,accent:'FFE000',emphasis:true,captionSize:76});
"""

# Sample away from text and arrow, in output coordinates on a 540 by 960 grid.
SAMPLES = """()=>{
 cvEditor.drawFrame();
 const ctx=cvEditor.canvas.getContext('2d');
 return [150,390].map(x=>[...ctx.getImageData(x,640,1,1).data].slice(0,3));
}"""


def exercise(page, clip):
    fx.loaded(page, clip)
    page.evaluate("()=>cvEditor.seek(1.4)")
    page.wait_for_function("()=>!cvEditor.video.seeking && cvEditor.video.currentTime===1.4")
    fx.reveal(page, 'layers', '#cvLayerKind').select_option('comparison')
    page.click('#cvLayerAdd')
    fx.saved(page, 2)
    field = lambda key: page.locator('#cvLayerEdit [data-layer-field=' + key + ']')
    for key, color in [('left', 'red'), ('right', 'lime')]:
        png = page.evaluate("""color=>{
         const c=document.createElement('canvas');c.width=128;c.height=100;
         const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(20,8,88,88);
         return c.toDataURL().split(',')[1];
        }""", color)
        field(key).set_input_files({'name': key+'.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(png)})
        credit = field(key+'Credit')
        credit.fill('Synthetic '+key)
        credit.blur()
        for flag in ['identity', 'relevant', 'cleared']:
            assert max(sum(page.evaluate(SAMPLES), [])) < 32, (key,flag,page.evaluate(SAMPLES))
            field(key+flag).check()
    page.wait_for_function("() => ("+SAMPLES+")()[0][0]>230")
    assert page.evaluate(SAMPLES)[1][1] > 230
    live = page.evaluate("""()=>{
        const {canvas}=cvEditor, p=canvas.getContext('2d').getImageData(0,0,540,960).data;
        const visible=(channel,x)=>{const pixels=[];
         for(let y=500;y<740;y++)if(p[4*(y*540+x)+channel]>200)pixels.push(y);
         return [Math.min(...pixels),Math.max(...pixels)];
        };
        return [visible(0,150),visible(1,390)];
    }""")
    page.wait_for_function("()=>!cvVersionEditor.entry().pending&&!cvVersionEditor.entry().dirty")
    saved = fx.server_clip(page.context, clip)
    row = saved['layers'][0]
    assert row['at'] == .4 and row['duration'] == 1.2 and row['editorial_reason'] == 'spoken_comparison', row
    field('reverse').check()
    page.evaluate("()=>cvEditor.restoreHistory('undo')")
    assert not field('reverse').is_checked()
    page.wait_for_function("()=>!cvVersionEditor.entry().pending&&!cvVersionEditor.entry().dirty")
    page.reload(wait_until='networkidle')
    fx.loaded(page, clip)
    page.evaluate("()=>cvEditor.seek(1.5)")
    page.wait_for_function("() => ("+SAMPLES+")()[1][1]>230")
    api = page.context.request
    revision = fx.server_clip(page.context, clip)['revision']
    response = api.post(f"{fx.HOST}/api/clips/{clip}/preview", data={"revision": revision})
    assert response.status == 202, response.text()
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        proof = fx.server_clip(page.context, clip).get('preview') or {}
        if proof.get('revision') == revision:
            break
        page.wait_for_timeout(250)
    else:
        raise AssertionError(api.get(f"{fx.HOST}/api/state").json()["jobs"][:1])
    file = fx.FOLDER / 'api' / 'exports' / proof['file']
    for at, active in [(.2, False), (.5, True), (1.5, True), (1.7, False)]:
        raw = subprocess.check_output([str(fx.ROOT / 'data/tools/ffmpeg.exe'), '-v','error','-threads','1',
            '-i',str(file),'-ss',str(at),'-an','-frames:v','1','-filter_threads','1','-vf',
            'scale=540:960,format=rgb24','-f','rawvideo','-'])
        for x, channel in [(150, 0), (390, 1)]:
            assert (raw[3*(540*640+x)+channel] > 200) == active, (x, at)
            if active:
                ys = [y for y in range(500,740) if raw[3*(540*y+x)+channel] > 200]
                assert max(abs(a-b) for a,b in zip(live[channel], [min(ys),max(ys)])) <= 2
                assert min(ys) >= .55*960 and max(ys) < .8*960
        if at == .5:
            gap = [raw[i:i+3] for y in range(540,651) for x in range(214,326) for i in [3*(540*y+x)]]
            assert sum(r>185 and g>150 and b<80 for r,g,b in gap)>100, 'Missing active speech'
            assert sum(min(rgb)>185 for rgb in gap)>80, 'Missing arrow'
    # A missing local asset on reload suppresses both cutouts, including the arrow.
    for file in (fx.FOLDER / 'api' / 'uploads').glob('*.rgba'):
        file.unlink()
        break
    page.reload(wait_until='networkidle')
    fx.loaded(page, clip)
    page.evaluate("()=>cvEditor.seek(1.5)")
    page.wait_for_load_state('networkidle')
    assert max(sum(page.evaluate(SAMPLES), [])) < 32
    fx.reveal(page, 'layers', '#cvLayerRows [data-layer-id]').click()
    field('left').set_input_files({'name':'other.png','mimeType':'image/png','buffer':base64.b64decode(png)})
    page.wait_for_function("()=>cvEditor.activeDraft().layers[0].left.credit===''")
    current = page.evaluate("()=>cvEditor.activeDraft().layers[0]")
    assert current['right'] == row['right']
    assert current['left']['assetId'] == row['right']['assetId']
    for key in ['identity','relevant','cleared']:
        assert current['left'][key] is False
    print('Compared both assets in the live canvas and encoded MP4, checked timing and missing-art fallback.')


if __name__ == '__main__':
    fx = clock.fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker) == 1
    fx.FIXTURE = fx.FIXTURE.replace(marker, SETUP + marker).replace('testsrc2=size=', 'color=black:size=')
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
