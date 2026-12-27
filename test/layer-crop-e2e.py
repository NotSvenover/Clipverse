"""One source crop, two layer types, undo, reload and independent decoded output."""
import importlib.util
import subprocess
import time
from pathlib import Path

spec = importlib.util.spec_from_file_location('clock_machine', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 clip.layout='fit';
 clip.outputFps=30;
 clip.hookEnabled=false;
 clip.hideCaptions=true;
 clip.layers=['replay','insert'].map((kind,i)=>({kind,id:'image'+i,at:i?2.45:.1,duration:1.75,
   seek:2,enabled:true,x:.5,y:0,size:1,mute:true,volume:1,fadeIn:0,fadeOut:0,
   ...(i?{assetId:sourceId,credit:'Synthetic',cleared:true}:{rate:.5})}));
"""
CROP = dict(sourceWidth=320,sourceHeight=180,left=160,top=0,width=160,height=80)


def preview(page, clip):
    api = page.context.request
    current = fx.server_clip(page.context, clip)
    response = api.post(f"{fx.HOST}/api/clips/{clip}/preview", data={"revision": current["revision"]})
    assert response.status == 202, response.text()
    deadline = time.monotonic() + 55
    while time.monotonic() < deadline:
        latest = fx.server_clip(page.context, clip)
        proof = latest.get("preview") or {}
        if proof.get("revision") == current["revision"]:
            break
        page.wait_for_timeout(200)
    else:
        raise AssertionError(api.get(f"{fx.HOST}/api/state").json()["jobs"][:1])
    path = fx.FOLDER / 'api' / 'exports' / proof["file"]
    for sec in (.45, 3.25):
        raw = subprocess.check_output([str(fx.ROOT / 'data/tools/ffmpeg.exe'), '-v','error','-nostdin',
            '-threads','1','-i',str(path),'-an','-ss',str(sec),'-frames:v','1','-filter_threads','1',
            '-vf','scale=540:960,format=rgb24,crop=2:960:260:0','-f','rawvideo','-'])
        lit = [i for i in range(960) if raw[6*i+1]>165 and raw[6*i]<55]
        assert len(lit) >= 268 and lit[0]==0 and 268<=lit[-1]<=271,(sec,len(lit),lit[:2],lit[-2:])


def select_row(page, i):
    fx.reveal(page, 'layers', f'#cvLayerRows [data-layer-id="image{i}"]').click()


def open_crop(page):
    page.locator('#cvLayerEdit [data-layer-field=crop]').click()
    page.wait_for_function('()=>document.querySelector("#cvCrop [data-ok]")?.disabled===false')
    assert page.locator('#cvCrop video').evaluate('el=>el.paused&&el.muted')
    assert page.evaluate('()=>document.documentElement.scrollWidth <= innerWidth+1')
    assert page.locator('#cvCrop').evaluate('el=>el.clientWidth>=el.scrollWidth&&el.clientHeight>=el.scrollHeight')


def exercise(page, clip):
    fx.loaded(page, clip)
    original=fx.server_clip(page.context,clip)['layers']
    for i, width in enumerate([1440,390]):
        page.set_viewport_size({'width':width,'height':900})
        select_row(page, i)
        open_crop(page)
        page.locator('[data-edge=nw]').press('Shift+ArrowDown')
        assert page.locator('[data-size]').inner_text()=='320 × 160 px'
        page.locator('#cvCrop input[type=range]').press('End')
        page.wait_for_function('()=>!document.querySelector("#cvCrop video").seeking')
        actual=page.locator('#cvCrop video').evaluate('v=>v.currentTime')
        assert abs(actual-(2.875 if not i else 3.75))<.005,actual
        page.locator('#cvCrop summary').click()
        fields=page.locator('#cvCrop input[type=number]')
        fields.nth(1).fill('3')
        assert page.locator('#cvCrop [data-ok]').is_disabled()
        for index,key in enumerate(['left','top','width','height']):
            fields.nth(index).fill(str(CROP[key]))
        page.locator('#cvCrop [data-ok]').click()
        fx.saved(page,i+2)
        row=fx.server_clip(page.context,clip)['layers'][i]
        assert row['crop']==CROP
        assert {k:v for k,v in row.items() if k!='crop'}==original[i],row
    page.set_viewport_size({'width':320,'height':660})
    select_row(page,1)
    open_crop(page)
    page.screenshot(path=fx.FOLDER/'crop320.png')
    area=page.locator('#cvCrop [data-edge=move]').bounding_box()
    x,y=area['x']+area['width']/2,area['y']+area['height']/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x-40,y+21,steps=3)
    page.mouse.up()
    assert page.locator('#cvCrop input[type=number]').nth(0).input_value()!='160'
    page.locator('#cvCrop [data-full]').click()
    page.keyboard.press('Escape')
    page.wait_for_selector('#cvCrop',state='detached')
    assert fx.server_clip(page.context,clip)['revision']==3
    assert page.evaluate('()=>cvEditor.activeDraft().layers[1].crop')==CROP
    page.set_viewport_size({'width':1440,'height':900})
    select_row(page,1)
    page.locator('#cvLayerEdit').get_by_text('Volledig beeld', exact=True).click()
    fx.saved(page,4)
    assert 'crop' not in fx.server_clip(page.context,clip)['layers'][1]
    page.click('#undoEdit')
    fx.saved(page,5)
    page.reload(wait_until='networkidle')
    fx.loaded(page,clip)
    assert [row.get('crop') for row in fx.server_clip(page.context,clip)['layers']]==[CROP,CROP]
    for sec in (1.45,4.25):
        page.evaluate('t=>cvEditor.seek(t)',sec)
        page.wait_for_function("""()=>{cvEditor.drawFrame();const c=cvEditor.canvas.getContext('2d');
        const rgb=y=>c.getImageData(260,y,1,1).data;
        return [4,262].every(y=>rgb(y)[1]>165&&rgb(y)[0]<55)&&rgb(280)[1]<125;}""")
    preview(page,clip)
    print('Cropped replay and insert agree on canvas and encoded frames. Timing intact.')


if __name__ == '__main__':
    fx=clock.fixture_module()
    marker="store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker)==1
    fx.FIXTURE=fx.FIXTURE.replace(marker,SETUP+marker).replace('testsrc2=size=320x180:rate=15',
        'color=black:s=320x180:r=15,drawbox=x=160:y=0:w=160:h=80:color=lime:t=fill')
    fx.run_browser=lambda clip:clock.run_browser(fx,clip,exercise)
    fx.main()
