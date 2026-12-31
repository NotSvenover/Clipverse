"""Verify the animated layer in the isolated editor, on disk and in a real export."""
import importlib.util
from pathlib import Path
import subprocess
import time

spec = importlib.util.spec_from_file_location('clock', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 Object.assign(clip,{layout:'fit',outputRatio:'9:16',hookEnabled:false,captionStyle:'claugh',preset:'viral-streamer',
  captionFlow:'focus',wordsPerGroup:2,accent:'FFF400',emphasis:true,captionSize:76});
 const assets=new Map(),storage={DATA:folder,disk:{check(){}},get:id=>assets.get(id),
  save(k,rec){store.run(rec.id,k,JSON.stringify(rec));assets.set(rec.id,rec);}};
 const excerpt=path.join(folder,'uploads','visual-proof.mp4');
 await media.run(['-y','-f','lavfi','-i','color=blue:size=432x432:rate=30','-t','2','-c:v','libx264',
  '-pix_fmt','yuv420p','-threads','1','-preset','ultrafast',excerpt],undefined,undefined,undefined,undefined,true);
 const assetId=await require('./lib/context-video').store({id:sourceId,file:excerpt,media:{fps:30}},
  {start:0,end:1.9},{left:0,top:0,width:432,height:432},'paw',clip.id,storage);
 clip.layers=require('./lib/layers').options({layers:[{id:'moment-0',kind:'detail',badge:'paw',assetId,at:1.0,
  duration:1.9,hit:.55,x:.5,y:.103,size:.49,motion:'smooth'}]}).layers;
 require('node:fs').unlinkSync(excerpt);
"""

def exercise(page, clip):
    fx.loaded(page, clip)
    fx.reveal(page, 'layers', '#cvLayerKind')
    page.locator('#cvLayerRows [data-layer-id="moment-0"]').first.click()
    field = lambda key: page.locator(f'#cvLayerEdit [data-layer-field={key}]')
    assert field('motion').input_value() == 'smooth'
    assert field('volume').count() == 0
    assert field('mute').count() == 0
    page.wait_for_function("""()=>{
      const c=cvEditor.canvas;
      cvEditor.drawFrame();
      const p=c.getContext('2d').getImageData(c.width*.5,c.height*.21,1,1).data;
      return p[2]>150&&p[0]<50;
    }""")
    field('motion').select_option('none')
    field('enabled').uncheck()
    page.wait_for_function("()=>cvEditor.activeDraft().layers[0].enabled===false")
    field('enabled').check()
    field('motion').select_option('smooth')
    field('hit').fill('0.60')
    field('hit').press('Tab')
    page.evaluate("()=>cvEditor.saveDraft()")
    saved=fx.server_clip(page.context,clip)
    layer=saved['layers'][0]
    assert layer['hit']==.6 and layer['enabled'] and layer['mute'] and layer['volume']==0, layer
    api=page.context.request
    media=fx.HOST+'/api/context-video/'+layer['assetId']
    assert api.get(media,headers={'Range':'bytes=0-31'}).status==206
    assert api.get(fx.HOST+'/api/context-video/untrusted').status==404
    revision=saved['revision']
    response=api.post(f"{fx.HOST}/api/clips/{clip}/preview",data={'revision':revision})
    assert response.status==202, response.text()
    deadline=time.monotonic()+70
    while time.monotonic()<deadline:
        proof=fx.server_clip(page.context,clip).get('preview') or {}
        if proof.get('revision')==revision:
            break
        page.wait_for_timeout(250)
    else:
        raise AssertionError(api.get(f"{fx.HOST}/api/state").json()["jobs"][:1])
    file=fx.FOLDER/'api'/'exports'/proof['file']
    for at,active in [(0.8,False),(1.6,True),(2.6,True),(3.1,False)]:
        rgb=subprocess.check_output([str(fx.ROOT/'data/tools/ffmpeg.exe'),'-v','error','-threads','1',
            '-ss',str(at),'-i',str(file),'-an','-frames:v','1','-filter_threads','1','-vf',
            'scale=540:960,format=rgb24','-f','rawvideo','-'])
        i=3*(540*202+270)
        assert (rgb[i+2]>150 and rgb[i]<50)==active, (at,list(rgb[i:i+3]))
    assert not list((fx.FOLDER/'api').rglob('*.pngs'))
    print('Moment preview, controls, persistence, offline media, range, export timing and cleanup passed.')

if __name__ == '__main__':
    fx=clock.fixture_module()
    marker="store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker)==1
    fx.FIXTURE=fx.FIXTURE.replace(marker,SETUP+marker).replace('testsrc2=size=','color=black:size=')
    fx.run_browser=lambda clip:clock.run_browser(fx,clip,exercise)
    fx.main()
