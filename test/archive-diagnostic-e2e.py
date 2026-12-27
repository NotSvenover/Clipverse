"""Opt-in local archive comparison. Requires the private live/VOD fixture,
installed Parakeet and FFmpeg, Python Playwright, and headless Edge.

Set CLIPVERSE_ARCHIVE_FIXTURE to the directory of the two recordings, both
proof files and clock-input.json. Use an unused loopback test port. Only the
test's own copies and records are disposable. Keep screenshots private.
"""
import os
from pathlib import Path
import re
import subprocess
from uuid import uuid4

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
RUN = os.environ.get('CLIPVERSE_TEST_RUN') or 'archive-ui-' + uuid4().hex[:12]
PORT = int(os.environ.get('CLIPVERSE_TEST_PORT', '3576'))
HOST = f'http://127.0.0.1:{PORT}'
OUT = ROOT / 'test-output' / RUN
FLAGS = (subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS) if os.name == 'nt' else 0
START = """
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto'),assert=require('node:assert/strict');
const {CLIPVERSE_TEST_RUN:run,CLIPVERSE_ARCHIVE_FIXTURE:fixture,CLIPVERSE_TEST_PORT:port}=process.env;
assert.ok(/^archive-ui-[a-f0-9]{12}$/.test(run)&&fixture&&+port>=3400&&+port<65536);
assert.ok(process.env.CLIPVERSE_CPU_ONLY==='1'&&process.env.CLIPVERSE_OFFLINE==='1');
global.fetch=async()=>{throw Error('Offline test')};
const {app,db}=require('./server'),media=require('./lib/media');
const parakeet=require('./lib/parakeet'),{decodeSpeech}=require('./lib/speech');
const dir=path.resolve('test-output',run,'api');
assert.equal(media.scratchDirectory(),path.join(dir,'tmp'));
assert.equal(path.relative(path.join(dir,'clipverse.sqlite'),db.prepare('PRAGMA database_list').get().file),'');
assert.equal(db.prepare('SELECT count(*) AS n FROM records').get().n,0);
assert.ok(parakeet.prefer('en'),'Local English model required');
const signal=AbortSignal.timeout(180000),created=new Date().toISOString();
const insert=db.prepare('INSERT INTO records VALUES (?,?,?)');
const save=(kind,row)=>insert.run(row.id,kind,JSON.stringify(row));
const read=name=>JSON.parse(fs.readFileSync(path.join(fixture,name+'.json'),'utf8'));
const input=read('clock-input'),proof=read('vod-proof');
assert.ok(proof.verified.creator&&proof.verified.exactDate&&proof.verified.streamPath);
assert.equal(proof.radar.streamId,input.stream);
async function source(id){
 const file=path.join(dir,'uploads',id+'.mp4');
 fs.copyFileSync(path.join(fixture,id+'.mp4'),file,fs.constants.COPYFILE_EXCL);
 const sha256=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 assert.equal(sha256,read(id+'-proof').sha256.toLowerCase());
 const info=await media.probe(file,signal);
 assert.ok(info.audio);
 const {data}=await media.run(['-i',file,'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],
  undefined,8*1024**2,undefined,signal);
 const samples=new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
 const transcript=await decodeSpeech(samples,'en',{signal,retryLowConfidence:false,
  decode:(audio,lang,retry)=>parakeet.decode(audio,lang,retry,false,signal,[],()=>{throw Error('Local model required')})});
 assert.ok(transcript.length>0);
 return {id,file,sha256,media:info,transcript,created,name:id+'.mp4',creator:'Fixture',platform:'Twitch',broadcastId:input.stream};
}
async function start(){
 console.log('Preparing local pair, CPUs '+os.availableParallelism()+', priority '+os.getPriority(0));
 let live,vod;
 try{live=await source('live');vod=await source('vod')}finally{await parakeet.close()}
 live.liveWindow={estimatedStartedAt:input.liveStart,start:0,end:live.media.duration};
 const {size,mtimeMs}=fs.statSync(vod.file),{version,origin,mediaEnd,date,streamId}=proof.radar;
 const scan={start:origin,end:mediaEnd},identity={size,mtimeMs,sha256:vod.sha256};
 vod.radar={...proof.radar,vod:'9001',scan,identity,mode:'full',start:0,end:mediaEnd-origin};
 save('source',live);save('source',vod);
 const clip={id:'review',sourceId:live.id,created,revision:1,title:'Local review',captions:[],
  preset:'clean',layout:'blur',...input.windows[0]};
 save('clip',clip);
 save('archive-search',{id:'archive-v2-9001',vod:vod.radar.vod,name:'Fixture',updated:created,date,streamId,
  range:scan,mode:'full',duration:mediaEnd,entries:[{version,sourceId:vod.id,sha256:vod.sha256,scan}]});
 const server=app.listen(+port,'127.0.0.1',()=>console.log('READY '+run));
 process.stdin.resume();
 process.stdin.once('end',()=>{
  server.closeAllConnections();
  server.close(()=>{
   const records=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
   assert.deepEqual(records('clip'),[clip]);
   assert.equal(records('job').length,0);
   const reports=records('archive-comparison');
   assert.equal(reports.length,1);
   assert.ok(reports[0].eligible===false&&reports[0].offset===null&&!reports[0].copyId);
   db.close();process.exit(0);
  });
 });
}
setTimeout(()=>process.exit(1),310000).unref();
start().catch(e=>{console.error(e.message);process.exit(1)});
"""


def compare(page, button, extra=False):
    with page.expect_response(HOST + '/api/radar/compare', timeout=130000) as hit:
        button.click()
        if extra:
            assert button.is_disabled()
            assert 'Extra beelden' in page.locator('#archiveCopyStatus').inner_text()
    assert hit.value.ok, hit.value.status
    assert hit.value.request.post_data_json.get('diagnostic', False) is extra
    return hit.value.json()


def blocked(panel):
    assert panel.locator('#archiveConfirmed,#archiveCopy,[data-edit]').count() == 0
    assert 'Je montage blijft ongewijzigd' in panel.inner_text()


def settled(page, times):
    page.wait_for_function("""times=>{
      const videos=[...document.querySelectorAll('#archiveCompare video')];
      return videos.length===2 && videos.every((v,i)=>!v.error && v.paused && !v.seeking &&
        v.readyState>=3 && v.videoWidth>0 && Math.abs(v.currentTime-times[i])<.045);
    }""", arg=times)
    assert page.evaluate("""times=>[...document.querySelectorAll('#archiveCompare video')].every((v,i)=>
      v.parentNode.firstChild.textContent.trim()===v.getAttribute('aria-label')+' · '+times[i].toFixed(2).replace('.',',')+' s')
    """, times)


def hint_at(panel, seconds):
    expected = f'{int(seconds)//3600:02}:{int(seconds)//60%60:02}:{int(seconds)%60:02}'
    message = panel.locator('[data-archive-hint]').inner_text()
    assert re.findall(r'\d+:\d\d:\d\d', message) == [expected], message
    return message


def frame_agreement(panel):
    # Read the actual browser-decoded frames independently of the server matcher.
    # Keep only a similarity scalar. These two fixture views have the same crop.
    return panel.evaluate("""p=>{
      const canvas=document.createElement('canvas');
      canvas.width=64;canvas.height=36;
      const ctx=canvas.getContext('2d');
      const [a,b]=[...p.querySelectorAll('video')].map(v=>{
        ctx.drawImage(v,0,0,64,36);
        return ctx.getImageData(0,0,64,36).data;
      });
      let x=0,y=0,xx=0,yy=0,xy=0;
      for(let i=0;i<a.length;i+=4){
        const u=a[i]+a[i+1]+a[i+2],v=b[i]+b[i+1]+b[i+2];
        x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
      }
      const n=a.length/4;
      return (xy-x*y/n)/Math.sqrt((xx-x*x/n)*(yy-y*y/n));
    }""")


def picture(page, panel, width, name):
    blocked(panel)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    assert panel.evaluate('p=>p.scrollWidth<=p.clientWidth+1')
    videos = panel.locator('video')
    a, b = [videos.nth(i).bounding_box() for i in range(2)]
    assert min(a['width'], b['width']) >= 250
    if width == 390:
        assert b['y'] >= a['y']+a['height']
    else:
        assert b['x'] >= a['x']+a['width']
    # Let the native controls' transient loading animation finish before saving the review image.
    page.wait_for_timeout(850)
    agreement = frame_agreement(panel)
    print(name, width, 'player widths', round(a['width']), round(b['width']),
          'frame correlation', round(agreement, 3), flush=True)
    panel.screenshot(path=str(OUT / f'{name}-{width}.png'))
    if name != 'conflict':
        assert agreement > .9, agreement


def play(page, panel, index):
    video = panel.locator('video').nth(index)
    before = video.evaluate('v=>v.currentTime')
    # Edge's play control sits above the scrub bar and both share the left edge.
    video.hover()
    video.click(position=dict(x=24, y=video.bounding_box()['height']-48))
    page.wait_for_function("""([i,t])=>{
      const v=document.querySelectorAll('#archiveCompare video');
      return !v[i].paused && v[i].currentTime>t+.1 && v[1-i].paused;
    }""", arg=[index, before])


def exercise(page, api):
    page.goto('/#batch', wait_until='networkidle')
    panel = page.locator('#archiveCompare')
    open_pair = page.locator('#archiveHistory [data-compare="review"]')
    original = api.get('/api/state').json()['clips']
    first = compare(page, open_pair)
    check = panel.get_by_role('button', name='Controleer dit stukje')
    check.wait_for()
    assert first['eligible'] is False and first['offset'] is None and 'diagnostic' not in first
    assert first['conflict']['gap'] > 0
    settled(page, [first['timing'][key]['start'] for key in ('reference', 'source')])
    for width in (1280, 390):
        page.set_viewport_size(dict(width=width, height=844))
        picture(page, panel, width, 'conflict')
    result = compare(page, check, extra=True)
    toggle = panel.locator('[data-rewind-review]')
    toggle.wait_for()
    assert {k: v for k, v in result.items() if k != 'diagnostic'} == first
    hint = result['diagnostic']
    assert hint['status'] == 'review'
    assert abs(hint['local']['image']['offset']-hint['local']['sound']['offset']) <= .15
    assert abs(hint['archiveAt']-hint['bounds']['archive']['start']-first['conflict']['at']) < .002
    at = [hint['liveAt'], hint['sourceAt']]
    starts = [hint['bounds'][k]['start'] for k in ('live', 'source')]
    print('Measured point', at, 'scene', starts, 'VOD', hint['archiveAt'], flush=True)
    assert api.post('/api/radar/copy', data=dict(id=first['id'], confirmed=True)).status == 400
    for width in (390, 1280):
        page.set_viewport_size(dict(width=width, height=844))
        settled(page, at)
        focus = hint_at(panel, hint['archiveAt'])
        picture(page, panel, width, 'point')
        assert toggle.inner_text() == 'Bekijk de hele scène'
        for i in (0, 1, 0):
            play(page, panel, i)
        toggle.click()
        settled(page, starts)
        assert hint_at(panel, hint['bounds']['archive']['start']) != focus
        assert toggle.inner_text() == 'Terug naar de afwijking'
        picture(page, panel, width, 'scene')
        play(page, panel, 1)
        play(page, panel, 0)
        toggle.press('Enter')
        settled(page, at)
        assert hint_at(panel, hint['archiveAt']) == focus
        blocked(panel)
        picture(page, panel, width, 'returned')
        play(page, panel, 1)
        page.evaluate("window.previousPair=[...document.querySelectorAll('#archiveCompare video')]")
        panel.locator('[data-close-compare]').click()
        panel.wait_for(state='hidden')
        assert panel.locator('video').count() == 0
        page.wait_for_function('previousPair.every(v=>v.paused)')
        page.reload(wait_until='networkidle')
        assert compare(page, open_pair) == result
        toggle.wait_for()
        blocked(panel)
    assert api.get('/api/state').json()['clips'] == original


def main():
    if not os.environ.get('CLIPVERSE_ARCHIVE_FIXTURE'):
        print('SKIP Requires CLIPVERSE_ARCHIVE_FIXTURE with the local evidence pair')
        return
    assert re.fullmatch('archive-ui-[a-f0-9]{12}', RUN) and 3400 <= PORT < 65536
    OUT.mkdir(parents=True, exist_ok=False)
    print('Private screenshots', OUT, flush=True)
    env = dict(os.environ, CLIPVERSE_TEST_RUN=RUN, CLIPVERSE_TEST_PORT=str(PORT), CLIPVERSE_CPU_ONLY='1',
               CLIPVERSE_OFFLINE='1', CLIPVERSE_PARAKEET='1', OMP_NUM_THREADS='1', UV_THREADPOOL_SIZE='1')
    server = subprocess.Popen(['node', '-e', START], cwd=ROOT, env=env, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, text=True, creationflags=FLAGS)
    try:
        for line in server.stdout:
            if line.strip() == 'READY ' + RUN:
                break
            print(line.strip(), flush=True)
        else:
            raise RuntimeError('Isolated archive fixture could not start')
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='msedge', headless=True,
                                         args=['--disable-background-networking', '--mute-audio', '--disable-gpu'])
            try:
                ctx = browser.new_context(base_url=HOST, viewport=dict(width=1280, height=844))
                errors, posts = [], []
                ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(HOST+'/') else r.abort())
                page = ctx.new_page()
                page.set_default_timeout(12000)
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
                page.on('request', lambda r: posts.append(r.url) if r.method == 'POST' else None)
                try:
                    exercise(page, ctx.request)
                    assert not errors, errors
                    # The normal studio polls the isolated database for reminder rows.
                    writes = [p for p in posts if p != HOST + '/api/publishing/planAlerts']
                    assert writes == [HOST + '/api/radar/compare'] * 4, writes
                except Exception:
                    page.screenshot(path=str(OUT / 'failed.png'))
                    print(errors, posts, page.locator('#archiveCompare').inner_text(), flush=True)
                    print(page.evaluate("""[...document.querySelectorAll('#archiveCompare video')].map(v=>
                      [v.currentTime,v.paused,v.readyState,v.seeking,v.error?.code])"""), flush=True)
                    raise
            finally:
                browser.close()
    finally:
        server.stdin.close()
        try:
            server.wait(timeout=6)
        except subprocess.TimeoutExpired:
            server.terminate()
            server.wait(timeout=5)
        # Remove only the fresh copies and isolated private transcript database.
        for rel in ('uploads/live.mp4', 'uploads/vod.mp4', 'clipverse.sqlite', 'clipverse.sqlite-wal', 'clipverse.sqlite-shm'):
            file = OUT / 'api' / rel
            if file.is_file():
                file.unlink()
    assert server.returncode == 0
    print('PASS Separate playback, scene and measured point, cache, original clip and copy block')


if __name__ == '__main__':
    main()
