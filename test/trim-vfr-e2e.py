"""Optional Edge check for trim-vfr.test.js. It passes only fresh synthetic files."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
from time import monotonic,sleep
from playwright.sync_api import sync_playwright


root = Path(__file__).resolve().parents[1]
folder = Path(sys.argv[1]).resolve()
assert folder.parent==root/'test-output' and folder.name==os.environ['CLIPVERSE_TEST_RUN']
assert folder.name.startswith('trim-') and os.environ['CLIPVERSE_CPU_ONLY']=='1'


def video(path):
    assert path.resolve().parent==folder
    return 'data:video/mp4;base64,'+base64.b64encode(path.read_bytes()).decode('ascii')


START = """
const name=process.env.CLIPVERSE_TEST_RUN;
if(!/^trim-[a-f0-9-]{36}$/.test(name)||process.env.CLIPVERSE_CPU_ONLY!=='1')throw Error('Missing fixture');
const path=require('node:path'),dir=path.resolve('test-output',name,'api');
const {app,db}=require('./server'),media=require('./lib/media');
if(path.relative(path.join(dir,'clipverse.sqlite'),db.prepare('PRAGMA database_list').get().file)||
 media.scratchDirectory()!==path.join(dir,'tmp'))throw Error('Isolation failed');
media.configure({threads:()=>1,mode:()=>'eco'});
const server=app.listen(0,'127.0.0.1',()=>console.log('READY '+server.address().port));
process.stdin.resume();
process.stdin.once('end',()=>{server.closeAllConnections();server.close(()=>{db.close();process.exit(0)})});
setTimeout(()=>process.exit(1),45000).unref();
"""


def inspect_step(browser,segments):
    flags = (subprocess.CREATE_NO_WINDOW | subprocess.IDLE_PRIORITY_CLASS) if os.name=='nt' else 0
    with subprocess.Popen(['node','-e',START],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          text=True,creationflags=flags) as server:
        try:
            line = next(line for line in server.stdout if line.startswith('READY '))
            host = 'http://127.0.0.1:'+str(int(line.split()[1]))
            context = browser.new_context(base_url=host,viewport=dict(width=1440,height=900))
            context.route('**/*',lambda route:route.continue_() if route.request.url.startswith(host+'/') else route.abort())
            try:
                editor(context,segments)
            finally:
                context.close()
        finally:
            server.stdin.close()
            try:
                server.wait(timeout=4)
            except subprocess.TimeoutExpired:
                server.terminate()
                raise


def editor(context,segments):
    api = context.request
    def create(name,end):
        source = api.post('/api/sources',multipart={'video':dict(name=name,mimeType='video/mp4',buffer=(folder/name).read_bytes())})
        assert source.ok,source.text()
        draft = api.post('/api/sources/'+source.json()['id']+'/draft',data=dict(start=0,end=end))
        assert draft.ok,draft.text()
        return draft.json()['id']
    first,other = create('source.mp4',3.4),create('long.mp4',8.5)
    route = '/api/clips/'+first
    updated = api.patch(route,data=dict(revision=1,segments=segments,start=.089,end=3.2,
                                        layout='fit',outputRatio='original',outputFps=30,normalizeAudio=False,
                                        captions=[],preset='original'))
    assert updated.ok,updated.text()
    for kind in ['preview','export']:
        start = api.post(route+'/'+kind,data=dict(revision=2))
        assert start.status==202,start.text()
        deadline = monotonic()+10
        while monotonic()<deadline:
            jobs = api.get('/api/state').json()['jobs']
            job = next(item for item in jobs if item['id']==start.json()['id'])
            if job['status']=='done':
                break
            assert job['status'] in ['queued','running'],job.get('error')
            sleep(.12)
        assert job['status']=='done',kind
    for query,status in [('source&at=-1',400),('source&at=1000',400),('other&at=0',400),
                         ('export&at=0&v=1&artifact=wrong',409),('preview&at=0&v=2&artifact=wrong',409)]:
        assert api.get(route+'/frame-times?view='+query).status==status,query
    page = context.new_page()
    errors,calls = [],[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('request',lambda req:calls.append(req.url) if '/frame-times?' in req.url else None)
    page.set_default_timeout(4000)
    page.goto('/#home',wait_until='networkidle')
    page.evaluate('id=>studioOpen(id)',first)
    page.wait_for_function('cvEditor.video.readyState>=2 && !cvEditor.video.seeking')

    def select(view):
        page.click('#previewModes [data-mode="'+view+'"]')
        page.wait_for_function('view=>mode===view&&player().readyState>=2&&!player().seeking',arg=view)

    def position(at):
        page.evaluate('at=>{player().currentTime=at}',at)
        page.wait_for_function('!player().seeking&&player().readyState>=2')

    def step(button,at,frame=None):
        page.click('#step'+button)
        page.wait_for_function('at=>Math.abs(player().currentTime-at)<.000003&&!player().seeking&&player().readyState>=2',arg=at)
        if frame is not None:
            actual = page.evaluate("""()=>{
                const ctx=document.createElement('canvas').getContext('2d');
                ctx.drawImage(player(),0,0);
                return Math.round(ctx.getImageData(6,6,1,1).data[0]*219/510);
            }""")
            assert actual==frame,(button,at,frame,actual)

    select('source')
    position(.06)
    step('Next',2/30,2)
    step('Back',1/30,1)
    position(.799)
    step('Next',1.5,45)
    step('Back',23/30,23)
    position(.1)
    count = len(calls)
    page.evaluate("""()=>{for(const key of ['Next','Next','Next','Next','Next','Back','Back'])
        document.querySelector('#step'+key).click()}""")
    page.wait_for_function('Math.abs(player().currentTime-.2)<.000003&&!player().seeking')
    assert len(calls)==count+1,calls
    page.keyboard.press('ArrowRight')
    page.wait_for_function('Math.abs(player().currentTime-7/30)<.000003&&!player().seeking')
    page.keyboard.press('ArrowLeft')
    page.wait_for_function('Math.abs(player().currentTime-.2)<.000003&&!player().seeking')
    assert len(calls)==count+1,calls
    select('edit')
    position(3.17)
    step('Next',1,23)
    assert page.locator('#segmentStart').input_value()=='1',page.locator('#segmentStart').input_value()
    step('Back',95/30,95)
    assert page.locator('#segmentStart').input_value()=='2.4'
    position(1.87)
    step('Next',.089,2)
    for ident, expected in [('segmentStart', .089), ('segmentEnd', .489)]:
        field = page.locator('#'+ident)
        assert abs(float(field.input_value())-expected) < .00001
        assert field.evaluate('(input) => input.validity.valid && input.step === ".001"')
    step('Back',56/30,56)
    for mode_name in ['proof','export']:
        select(mode_name)
        position(.123)
        step('Next',4/30)
        step('Back',3/30)
        assert page.evaluate('mode')==mode_name
    select('edit')
    # A directly playable MP4 normally hides this compatibility control.
    page.locator('#forceProxy').evaluate('button=>button.click()')
    page.wait_for_function('player().src.includes("browser=1")&&player().readyState>=2&&!player().seeking')
    position(1.51)
    page.click('#stepNext')
    page.wait_for_function('player().currentTime>1.51&&!player().seeking')
    assert 'view=browser' in calls[-1],calls
    # A user can select another clip while the packet request is in flight.
    pending = []
    page.route('**/frame-times?*',lambda route:pending.append(route))
    position(1.54)
    with page.expect_request('**/frame-times?*'):
        page.click('#stepNext')
    page.evaluate('window.inFlight=frameSteps.controller.signal')
    page.evaluate('id=>studioOpen(id)',other)
    page.wait_for_function('id=>cvEditor.currentClip()?.id===id&&cvEditor.video.readyState>=2&&!cvEditor.video.seeking',arg=other)
    page.wait_for_function('window.inFlight.aborted')
    assert pending
    pending[0].fulfill(json={'from':0,'through':3,'times':[0,1.8]})
    page.wait_for_timeout(70)
    assert page.evaluate('cvEditor.video.currentTime')==0
    page.unroute('**/frame-times?*')
    position(3.4)
    step('Back',29/30)
    step('Next',1)
    step('Next',211/30)
    step('Back',1)
    assert not errors,errors
    print('Step probe passed in editor, original, proof, export and browser copy, including repeated clicks and source change')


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
            inspect_step(browser,fixture['cases'][2]['segments'])
        for index,case in enumerate(fixture['cases'],1):
            page.evaluate("src=>{document.querySelector('#movie').src=src}",video(folder/f'clip-trim-{index}.mp4'))
            page.wait_for_function("document.querySelector('#movie').readyState>=2 && document.querySelector('#movie').videoWidth>0")
            readings = page.evaluate("""async segments=>{
                const source=document.querySelector('#source'),out=document.querySelector('#movie');
                const ctx=document.querySelector('canvas').getContext('2d',{willReadFrequently:true});
                async function sample(v,t){
                    // Edge stores presentation times in microseconds. A raw
                    // 11/30 can truncate to 366666 instead of PTS 366667.
                    await new Promise(resolve=>{v.onseeked=resolve;v.currentTime=Math.round(t*1e6)/1e6});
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
