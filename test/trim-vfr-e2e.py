"""Optional Edge check for trim-vfr.test.js. It passes only fresh synthetic files."""
import base64
import json
import os
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright


root = Path(__file__).resolve().parents[1]
folder = Path(sys.argv[1]).resolve()
assert folder.parent==root/'test-output' and folder.name==os.environ['CLIPVERSE_TEST_RUN']
assert folder.name.startswith('trim-') and os.environ['CLIPVERSE_CPU_ONLY']=='1'


def video(path):
    assert path.resolve().parent==folder
    return 'data:video/mp4;base64,'+base64.b64encode(path.read_bytes()).decode('ascii')


def inspect_step(page,fps):
    # Optional diagnosis of the editor's frame buttons. Use the actual handler
    # with a paused video and the source's measured rate, without starting an app.
    js = (root/'public'/'editor.js').read_text(encoding='utf-8')
    start = js.index('function step(direction)')
    handler = js[start:js.index("$('#stepBack')",start)]
    page.add_script_tag(content="""(()=>{
        const current=true,mode='edit',player=()=>document.querySelector('#source');
        const srcInfo=()=>({fps:%s}),clamp=(t,min,max)=>Math.max(min,Math.min(max,t));
        %s
        window.testStep=step;
    })()"""%(fps,handler))
    result = page.evaluate("""async ()=>{
        const video=document.querySelector('#source'),rows=[];
        const seek=change=>new Promise(resolve=>{
            video.requestVideoFrameCallback((time,meta)=>resolve(meta.mediaTime));
            change();
        });
        for(const [at,direction,expected] of [[.06,1,2],[.799,1,45],[1.5,-1,23]]){
            const before=await seek(()=>video.currentTime=at);
            const after=await seek(()=>window.testStep(direction));
            rows.push({at,direction,from:Math.round(before*30),actual:Math.round(after*30),expected});
        }
        return rows;
    }""")
    print('Step probe',fps,'fps',json.dumps(result))


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge',headless=True,
                                 args=['--disable-background-networking','--mute-audio','--disable-gpu'])
    try:
        page = browser.new_page()
        page.route('**/*',lambda route:route.abort())
        page.set_default_timeout(5000)
        page.set_content('<video id="source" muted></video><video id="movie" muted></video><canvas width="32" height="18"></canvas>')
        page.add_script_tag(path=str(root/'public'/'cut-order.js'))
        page.evaluate("src=>{document.querySelector('#source').src=src}",video(folder/'source.mp4'))
        page.wait_for_function("document.querySelector('#source').readyState>=2 && document.querySelector('#source').videoWidth>0")
        fixture = json.load(sys.stdin)
        if os.environ.get('CLIPVERSE_TRIM_STEP_PROBE')=='1':
            inspect_step(page,fixture['fps'])
        for index,case in enumerate(fixture['cases'],1):
            page.evaluate("src=>{document.querySelector('#movie').src=src}",video(folder/f'clip-trim-{index}.mp4'))
            page.wait_for_function("document.querySelector('#movie').readyState>=2 && document.querySelector('#movie').videoWidth>0")
            readings = page.evaluate("""async segments=>{
                const source=document.querySelector('#source'),out=document.querySelector('#movie');
                const ctx=document.querySelector('canvas').getContext('2d',{willReadFrequently:true});
                async function sample(v,t){
                    await new Promise(resolve=>{v.onseeked=resolve;v.currentTime=t});
                    ctx.drawImage(v,0,0,32,18);
                    return ctx.getImageData(6,6,1,1).data[0];
                }
                const frames=new Set();
                let i=0;
                for(const part of segments){
                    frames.add(i);
                    frames.add(i+1);
                    i+=Math.round((part.end-part.start)*30);
                    frames.add(i-1);
                }
                const checks=[];
                for(const n of frames){
                    const time=n/30,src=cvCut.sourceAt(segments,time);
                    checks.push([time,src,await sample(source,src),await sample(out,time)]);
                }
                return checks;
            }""",case['segments'])
            for time,src,before,after in readings:
                assert abs(before-after)<=2,(case['label'],time,src,before,after)
            print(case['label'],len(readings),'matching Edge frames')
    finally:
        browser.close()
