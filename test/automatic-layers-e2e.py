"""Local-only comparison edit, history, layer gates and real CPU preview encode."""
import importlib.util
from pathlib import Path
import subprocess
import time

spec = importlib.util.spec_from_file_location('clock', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 Object.assign(clip,{layout:'fit',outputRatio:'9:16',hookEnabled:false,captionStyle:'claugh',preset:'viral-streamer',
  captionFlow:'focus',wordsPerGroup:1,accent:'FFF400',emphasis:true,captionSize:76});
 clip.captions[0].text='iPhone 17 vs 18';
 clip.captions[0].words.forEach((w,i)=>w.text=clip.captions[0].text.split(' ')[i]);
 const song=path.join(folder,'uploads','bed.wav');
 await media.run(['-y','-f','lavfi','-i','sine=frequency=200:duration=7',song],undefined,undefined,undefined,undefined,true);
 const library=new Map(), save=(k,r)=>{store.run(r.id,k,JSON.stringify(r));library.set(r.id,r);};
 save('music',{id:'demo',file:song,duration:7,name:'demo.wav',created});
 const result=await require('./lib/automatic-layers').apply(clip,{bedId:'demo'},
  {get:id=>library.get(id),save,DATA:folder,disk:{check(){}}});
 if(!result.art||!result.bed)throw Error('Missing layer');
"""

def exercise(page, clip):
    fx.loaded(page, clip)
    page.wait_for_function("()=>document.querySelector('#cvBed').options.length===2")
    page.evaluate("()=>cvEditor.seek(2.1)")
    page.wait_for_function("()=>!cvEditor.video.seeking")
    fx.reveal(page, 'layers', '#cvLayerKind')
    page.locator('#cvLayerRows [data-layer-id="speech-bed"]').first.click()
    duck=page.locator('#cvLayerEdit [data-layer-field=duck]')
    assert duck.is_checked()
    duck.uncheck()
    page.wait_for_function("()=>!cvVersionEditor.entry().pending&&!cvVersionEditor.entry().dirty")
    assert fx.server_clip(page.context, clip)['layers'][1]['duck'] is False
    duck.check()
    page.wait_for_function("()=>!cvVersionEditor.entry().pending&&!cvVersionEditor.entry().dirty")
    assert fx.server_clip(page.context, clip)['layers'][1]['duck'] is True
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
    raw = subprocess.check_output([str(fx.ROOT / 'data/tools/ffmpeg.exe'), '-v','error','-threads','1',
        '-i',str(file),'-ss','2.1','-an','-frames:v','1','-filter_threads','1','-vf',
        'scale=540:960','-f','image2pipe','-vcodec','png','-'])
    (fx.FOLDER / 'pair.png').write_bytes(raw)
    print(fx.FOLDER / 'pair.png')
    # Each phone is coloured against black, only after the second name.
    for at, active in [(1.0, False),(2.1, True),(4.5, False)]:
        rgb = subprocess.check_output([str(fx.ROOT / 'data/tools/ffmpeg.exe'), '-v','error','-threads','1',
            '-i',str(file),'-ss',str(at),'-an','-frames:v','1','-filter_threads','1','-vf',
            'scale=540:960,format=rgb24','-f','rawvideo','-'])
        for x, channel in [(174,2),(366,0)]:
            assert (rgb[3*(540*685+x)+channel]>100) == active, (at,x)
    print('Automatic layers combined with speech and re-rendered after toggling ducking.')

if __name__ == '__main__':
    fx = clock.fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker) == 1
    fx.FIXTURE = fx.FIXTURE.replace(marker, SETUP + marker).replace('testsrc2=size=', 'color=black:size=')
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
