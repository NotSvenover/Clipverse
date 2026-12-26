"""Local-only monitor test. Generated tones, disposable SQLite and a headless browser."""
from array import array
import importlib.util
import math
from pathlib import Path
import subprocess
import time

spec = importlib.util.spec_from_file_location('clock_ui', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

SETUP = """
 clip.start=1;clip.end=12;clip.segments=[{start:1,end:12}];
 clip.normalizeAudio=false;clip.layout='fit';clip.outputRatio='original';
 clip.hookEnabled=false;clip.hideCaptions=true;
 const sounds=[];
 for(const [key,hz] of [['a',660],['b',930]]) {
  const aid=randomUUID(), wav=path.join(folder,'uploads',aid+'.wav');
  await media.run(['-y','-threads','1','-f','lavfi','-i','sine=frequency='+hz+':sample_rate=48000:duration=11',
   '-threads','1',wav],undefined,undefined,undefined,undefined,true);
  store.run(aid,'music',JSON.stringify({id:aid,name:key+'.wav',file:wav,created,duration:11}));
  sounds.push({id:key,kind:'sound',assetId:aid,cleared:true,credit:key==='a'?'Test 660 Hz':'Test 930 Hz met een lange naam',
   at:.75,seek:key==='a'?.2:.4,duration:10,volume:key==='a'?.7:.45,fadeIn:.25,fadeOut:.3});
 }
 const replay={id:'repeat',kind:'replay',at:.75,duration:10,seek:.1,mute:false,volume:.2};
 Object.assign(clip,require('./lib/layers').options({sourceAudio:{volume:.6},layers:[...sounds,replay]}));
"""

# Observe the existing media elements only. The Web Audio probes run inside
# this one local page with a silent destination, never on a system audio input.
PROBE = """
(() => {
 const make=document.createElement.bind(document);
 const created=[];
 document.createElement=(tag,...args)=>{
  const el=make(tag,...args);
  if(el instanceof HTMLMediaElement)created.push(el);
  return el;
 };
 const find=id=>created.find(el=>el.layerURL?.endsWith(id)&&el.getAttribute('src'));
 window.getTrack=key=>{
  const row=cvEditor.activeDraft().layers.find(r=>r.id===key);
  if(row?.kind==='sound')return find('/'+row.assetId);
  if(key==='source')return cvEditor.video;
  return created.find(el=>el.layerURL===cvEditor.video.getAttribute('src')&&el.getAttribute('src')&&
   el.tagName===(key==='repeat'?'VIDEO':'AUDIO'));
 };
 window.startMeters=async()=>{
  const ctx=new AudioContext(),silent=ctx.createGain();silent.gain.value=0;silent.connect(ctx.destination);
  await ctx.resume();
  const meters=['source','a','b','repeat'].map(k=>{
   const media=getTrack(k),input=ctx.createMediaElementSource(media);
   const meter=ctx.createAnalyser();
   meter.fftSize=2048;input.connect(meter);meter.connect(silent);
   return {k,media,meter};
  });
  const samples=new Float32Array(2048);
  window.levels=()=>meters.map(({k,media,meter})=>{
   meter.getFloatTimeDomainData(samples);
   let sum=0;
   for(const v of samples)sum+=v*v;
   return {key:k,rms:Math.sqrt(sum/samples.length),volume:media.volume,muted:media.muted,time:media.currentTime,
           paused:media.paused,ready:media.readyState,same:media===getTrack(k)};
  });
 };
})();
"""


def seek(page, at):
    page.evaluate('t=>{cvEditor.video.pause();cvEditor.seek(t)}', at)
    page.wait_for_function('t=>!cvEditor.video.seeking && Math.abs(cvEditor.video.currentTime-t)<.001', arg=at)
    page.evaluate('() => cvEditor.drawFrame()')


def hear(page, key):
    choice = '#cvAudioChoices [data-track="'+key+'"]' if key is not None else '#cvAudioTrial>div:first-child button'
    before, after = page.evaluate("""q=>{
        const video=cvEditor.video,t=video.currentTime;
        document.querySelector(q).click();
        return [t,video.currentTime];
    }""", choice)
    assert abs(after-before)<.01, (key,before,after)


def listen(page, key):
    hear(page, key)
    # Allow the analyser's rolling window to fill entirely with the new route.
    page.wait_for_timeout(140)
    levels = page.evaluate('levels()')
    print(key if key else 'source' if key=='' else 'mix', [round(r['rms'],5) for r in levels])
    for item in levels:
        name=item['key']
        expected=key is None or name=='source' or key==name
        assert item['same'] and not item['paused'], item
        assert item['muted'] is not expected and (item['volume']>0)==expected, item
        assert (item['rms']>.001)==expected, item
        if name in ('a','b'):
            target=levels[0]['time']-1-.75+(.2 if name=='a' else .4)
            assert abs(item['time']-target)<.14,(item,target)


def restored(page):
    assert not page.locator('#cvAudioTrial.listening').count()
    assert not page.locator('#wbStep[data-trial]').count()
    assert not page.locator('#cvAudioChoices [aria-pressed=true]').count()


def export_mix(page, clip):
    # Export during A. The local MP4 should contain the full saved mix,
    # including B, without saving a change to the editor document.
    hear(page,'a')
    page.locator('#studioExport').click()
    restored(page)
    deadline=time.monotonic()+50
    while time.monotonic()<deadline:
        draft=fx.server_clip(page.context,clip)
        if draft.get('export'):
            break
        page.wait_for_timeout(200)
    else:
        raise AssertionError(page.context.request.get(fx.HOST+'/api/state').json()['jobs'][:1])
    assert draft['revision']==1 and draft['export']['revision']==1
    file=fx.FOLDER/'api'/'exports'/draft['export']['file']
    raw=subprocess.check_output([str(fx.ROOT/'data/tools/ffmpeg.exe'),'-v','error','-threads','1',
                                 '-filter_threads','1','-i',str(file),'-ss','2','-t','1','-map','0:a:0',
                                 '-ar','12000','-ac','1','-f','s16le','-'])
    samples=array('h',raw)
    assert len(samples)==12000
    # Coherent single-bin amplitudes, measured over one second of the MP4.
    def tone(hz):
        step=2*math.pi*hz/len(samples)
        return 2*abs(sum(s*complex(math.cos(i*step),math.sin(i*step))
                         for i,s in enumerate(samples)))/len(samples)/32768
    tones=[tone(hz) for hz in (330,660,930,1170)]
    print('Exported tone amplitudes (source, A, B, control)',[round(t,4) for t in tones])
    assert min(tones[:3])>.01 and tones[3]<.002,tones


def mobile_and_reset(page):
    for width in [390,320]:
        page.set_viewport_size({'width':width,'height':840})
        page.locator('#cvAudioChoices [data-track=b]').click()
        assert page.locator('#wbStep').get_attribute('data-trial')=='Luisterproef · B'
        assert page.locator('#cvAudioTrial.listening').is_visible()
        page.wait_for_function("() => document.querySelector('#cvAudioTrial [role=status]').textContent.includes('lange naam')")
        page.locator('#cvAudioTrial').screenshot(path=str(fx.FOLDER/f'trial-{width}.png'))
        sizes=page.evaluate("""()=>{
          const panel=document.querySelector('#cvAudioTrial');
          return [panel.scrollWidth-panel.clientWidth,document.documentElement.scrollWidth-innerWidth,
           ...[...panel.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height)];
        }""")
        assert max(sizes[:2])<=1 and min(sizes[2:])>=44,(width,sizes)
        page.keyboard.press('Escape')
        restored(page)
    page.set_viewport_size({'width':1420,'height':940})
    hear(page,'a')
    fx.tool(page,'layers')
    restored(page)
    assert page.evaluate("()=>['a','b','repeat'].every(id=>!getTrack(id).muted)")
    page.locator('#cvLayerHear').click()
    hear(page,'b')
    page.locator('#previewModes [data-mode=source]').click()
    restored(page)
    assert page.locator('#cvAudioChoices [data-track=a]').is_disabled()
    assert page.evaluate("()=>['a','b','repeat'].every(id=>!getTrack(id))")
    page.locator('#previewModes [data-mode=edit]').click()
    assert page.locator('#cvAudioChoices [data-track=b]').is_enabled()


def temporary_mute(page,clip):
    # A real edit ends the audition. The shifted source uses its independent
    # player. A saved mute may be auditioned without permanently unmuting it.
    hear(page,'a')
    page.evaluate("""()=>cvEditor.editDoc(doc=>{
        doc.layers[1].mute=true;
        doc.sourceAudio.offset=.15;
    })""")
    fx.saved(page,2)
    restored(page)
    seek(page,2.4)
    assert not page.evaluate("!!getTrack('b')")
    hear(page,'b')
    page.wait_for_function("()=>getTrack('b')?.readyState>=2&&getTrack('shifted')?.readyState>=2")
    assert page.evaluate("""()=>cvEditor.video.volume===0&&getTrack('shifted').volume>0&&
        getTrack('a').muted&&!getTrack('b').muted&&getTrack('repeat').muted""")
    page.evaluate("window.originalB=getTrack('b')")
    hear(page,'a')
    assert page.evaluate("getTrack('b')===originalB&&originalB.muted")
    hear(page,'b')
    assert page.evaluate("getTrack('b')===originalB&&!originalB.muted")
    hear(page,None)
    assert page.evaluate("()=>!getTrack('b')&&!getTrack('a').muted&&!getTrack('repeat').muted")
    assert fx.server_clip(page.context,clip)['layers'][1]['mute']
    hear(page,'b')
    page.reload(wait_until='networkidle')
    fx.loaded(page,clip)
    fx.reveal(page,'audio','#cvAudioTrial')
    restored(page)
    seek(page,2.4)
    assert not page.evaluate("!!getTrack('b')")
    missing=fx.server_clip(page.context,clip)['layers'][1]['assetId']
    page.route(fx.HOST+'/api/cinematic/music/'+missing,lambda route:route.abort())
    hear(page,'b')
    page.wait_for_function("()=>document.querySelector('#cvAudioTrial [role=status]').textContent.includes('niet worden afgespeeld')")
    assert page.evaluate("getTrack('a').muted")
    hear(page,'a')
    page.evaluate('()=>cvEditor.editDoc(d=>d.layers[1].enabled=false)')
    fx.saved(page,3)
    restored(page)
    assert page.locator('#cvAudioTrial').is_hidden()
    print('Muted alternative, source shift, saved change, reload, unavailable asset and disabled layer passed.')


def exercise(page, clip):
    writes=[]
    page.add_init_script(PROBE)
    page.on('request',lambda r:writes.append((r.method,r.url)) if r.method in ('PATCH','PUT','DELETE') else None)
    fx.loaded(page,clip)
    baseline=fx.server_clip(page.context,clip)
    before=page.evaluate('()=>cvEditor.activeDraft()')
    link=fx.reveal(page,'layers','#cvLayerHear')
    assert 'Geluid A' in page.locator('#cvLayerRows [data-layer-id=a]').text_content()
    assert 'Geluid B' in page.locator('#cvLayerRows [data-layer-id=b]').text_content()
    link.click()
    assert page.locator('#cvAudioTrial').is_visible()
    seek(page,2.4)
    page.wait_for_function("() => ['a','b','repeat'].every(k=>getTrack(k)?.readyState>=2&&!getTrack(k).seeking)")
    page.evaluate("() => startMeters()")
    page.locator('#togglePlay').click()
    page.wait_for_function("() => levels().every(m=>m.rms>.001&&!m.paused)")
    for selection in ['a','b','a','','b',None]:
        listen(page,selection)
    page.evaluate('cvEditor.video.pause()')
    seek(page,1.2)
    hear(page,'a')
    assert 'begint' in page.locator('#cvAudioTrial [role=status]').text_content()
    seek(page,1.875)
    assert page.evaluate("""()=>Math.abs(getTrack('a').volume-.35*document.querySelector('#previewVolume').value)<.002""")
    seek(page,2.4)
    hear(page,None)
    mobile_and_reset(page)
    assert fx.server_clip(page.context,clip)==baseline
    assert page.evaluate('()=>cvEditor.activeDraft()')==before
    assert page.evaluate('()=>!cvVersionEditor.entry().dirty&&!cvVersionEditor.entry().pending')
    assert not writes,writes
    export_mix(page,clip)
    assert not writes,writes
    temporary_mute(page,clip)
    assert len(writes)==2,writes


if __name__ == '__main__':
    fx=clock.fixture_module()
    marker="store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker)==1
    fx.FIXTURE=fx.FIXTURE.replace(marker,SETUP+marker).replace("'anullsrc=r=16000:cl=mono'",
        "'sine=frequency=330:sample_rate=48000'").replace("'-t','7'","'-t','14'")
    fx.run_browser=lambda clip:clock.run_browser(fx,clip,exercise)
    fx.main()
