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
 clip.outputFps=25;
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
    for offset, expected in [(0.24, False), (.84, True), (1.04, True), (1.32, False)]:
        raw = subprocess.check_output(args + ['-ss', str(offset), '-frames:v', '1', '-filter_threads', '1', '-vf',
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


def check_motion(page, clip, annotation):
    motion=fx.reveal(page,'layers',f'#cvLayerRows [data-layer-id="{annotation["id"]}"]')
    motion.click()
    control=page.locator('#cvLayerEdit [data-layer-field=motion]')
    assert control.input_value()=='smooth'
    # Source time 5 at 2x is the transparent first frame. The DOM edit
    # outline stays available there, independently of the canvas opacity.
    page.evaluate('() => cvEditor.seek(5)')
    page.wait_for_function('() => !cvEditor.video.seeking && cvEditor.video.currentTime===5')
    page.evaluate('() => cvEditor.drawFrame()')
    outline=page.locator('#cvLayerOutline')
    assert outline.is_visible()
    beginning=outline.bounding_box()
    page.get_by_role('button',name='Ga naar laag',exact=True).click()
    page.wait_for_function('() => !cvEditor.video.seeking && Math.abs(cvEditor.video.currentTime-5.6)<.001')
    page.evaluate('() => cvEditor.drawFrame()')
    assert beginning['y'] > outline.bounding_box()['y']+1
    # Check the real canvas painter on both sides of the source jump.
    # The comparison path uses a fresh canvas and must not affect selection.
    samples=page.evaluate("""()=>{
        const doc=cvEditor.activeDraft(), c=document.createElement('canvas');
        c.width=540;c.height=960;
        const ctx=c.getContext('2d',{willReadFrequently:true});
        function paint(t,comparison,draft=doc) {
            ctx.fillStyle='black';ctx.fillRect(0,0,c.width,c.height);
            cvLayers.drawText(ctx,draft,t,comparison);
            if(ctx.globalAlpha!==1)throw Error('Opacity leaked into the next layer');
            const data=ctx.getImageData(0,110,540,180).data;
            let peak=0,moment=0,sum=0;
            for(let i=0;i<data.length;i+=4){
                const v=data[i];peak=Math.max(v,peak);
                if(v>8){sum+=v;moment+=v*Math.floor(i/2160)}
            }
            return [peak/255,sum?moment/sum:0];
        }
        try {
            const poses=Array.from({length:48},(_,i)=>paint(.5+i/60,true));
            const samples=[.48,.5,.56,.65,.74,.8,.98,1,1.04,1.18,1.26,1.30].map(t=>{
                const a=paint(t,true),b=paint(t,false);
                if(a[0]!==b[0]||a[1]!==b[1])throw Error('Different canvas at '+t);
                return a;
            });
            const row={...doc.layers.find(l=>l.kind==='text'),headline:true,claughAccent:true,label:'',text:'My first violin'};
            const draft={...doc,layers:[row]},plan=clipverseCaptions.contextTiming(row);
            const base=paint(.9,true,draft)[1];
            let drift=0;
            for(let i=0;i<48;i++){
                const t=.5+i/60,pose=clipverseCaptions.contextPose(plan,t);
                const [opacity,y]=paint(t,true,draft);
                if(Math.abs(opacity-pose.opacity)>.02)throw Error('Headline opacity at '+t);
                if(opacity>.18)drift=Math.max(drift,Math.abs(y-base-pose.dy/2));
            }
            return {poses,samples,drift};
        } finally { cvEditor.drawFrame() }
    }""")
    print('Headline maximum centre error at 60 fps',round(samples['drift'],3),'px')
    assert samples['drift']<.2
    poses,samples=samples['poses'],samples['samples']
    values=[a for a,_ in samples]
    assert values[:2]==[0,0] and values[-1]==0, values
    assert values[1:6]==sorted(values[1:6]) and values[8:]==sorted(values[8:], reverse=True), values
    assert all(v>.985 for v in values[5:9]), values
    assert abs(values[3]-.5)<.013 and abs(values[9]-.5)<.013, values
    base=samples[5][1]
    assert abs(samples[3][1]-base-3)<1 and abs(samples[9][1]-base+2)<1, samples
    print('Preview opacity', [round(a,3) for a in values])
    def ease(t):
        x=min(1,max(0,t))
        return x*x*x*(10+x*(6*x-15))
    errors=[]
    for i,(alpha,y) in enumerate(poses):
        enter=1-ease(i/60/.30)
        leave=1-ease((.8-i/60)/.24)
        assert abs(alpha-(1-enter)*(1-leave))<.02, (i,alpha)
        if alpha>.18:
            errors.append(abs(y-base-6*enter+4*leave))
    print('Canvas maximum centre error at 60 fps',round(max(errors),3),'px')
    assert max(errors)<1
    for rev,key in enumerate(['fade','none','smooth'],12):
        control.select_option(key)
        fx.saved(page,rev)
        assert fx.server_clip(page.context,clip)['layers'][0]==dict(annotation,motion=key)
    page.evaluate('() => cvEditor.restoreHistory("undo")')
    fx.saved(page,15)
    assert control.input_value()=='none'
    page.evaluate('() => cvEditor.restoreHistory("redo")')
    fx.saved(page,16)
    assert control.input_value()=='smooth'
    page.evaluate('() => cvEditor.seek(5)')
    page.wait_for_function('() => !cvEditor.video.seeking && cvEditor.video.currentTime===5')
    page.evaluate('() => cvEditor.drawFrame()')
    # Drag the transparent starting outline. The saved position must exclude
    # the 12 design units of entrance travel.
    b=outline.bounding_box()
    canvas=page.locator('#liveCanvas').bounding_box()
    scale=min(canvas['width']/1080,canvas['height']/1920)
    x,y=b['x']+b['width']/2,b['y']+b['height']/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x,y+20,steps=4)
    page.mouse.up()
    fx.saved(page,17)
    moved=fx.server_clip(page.context,clip)['layers'][0]
    drift=(moved['y']-annotation['y'])*1920-20/scale
    assert abs(drift)<4, (drift,moved)
    print('Motion, outline drag, live vs comparison, undo and redo passed. Drag drift',round(drift,3))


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
    assert row['motion']=='smooth'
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
    check_motion(page, clip, row)


if __name__ == "__main__":
    fx = clock.fixture_module()
    marker = "store.run(id,'clip',JSON.stringify(clip));"
    assert fx.FIXTURE.count(marker) == 1
    fx.FIXTURE = fx.FIXTURE.replace(marker, SETUP + marker)
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
