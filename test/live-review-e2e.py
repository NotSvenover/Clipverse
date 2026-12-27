"""Headless live shelf and monitoring QA. Requires Python Playwright, Edge and local Clipverse tools."""
from contextlib import contextmanager
import os
from pathlib import Path
import subprocess
import uuid

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
RUN = 'live-review-ui-' + uuid.uuid4().hex[:12]
WORK = ROOT / 'test-output' / RUN
MARK = 'Synthetic edit'


@contextmanager
def isolated_session(name, seed=False):
    """Keep this fixture runnable on a checkout without the external QA harness."""
    assert name == RUN and not seed
    script = "require('./server').app.listen(0,'127.0.0.1',function(){console.log('READY '+this.address().port)})"
    proc = subprocess.Popen(['node', '-e', script], cwd=ROOT, stdout=subprocess.PIPE, text=True,
                            env=dict(os.environ, CLIPVERSE_TEST_RUN=name, CLIPVERSE_CPU_ONLY='1'),
                            creationflags=subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS)
    try:
        port = next(line.split()[1] for line in proc.stdout if line.startswith('READY '))
        base = 'http://127.0.0.1:' + port
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='msedge', headless=True,
                                         args=['--disable-background-networking', '--mute-audio'])
            try:
                context = browser.new_context(base_url=base, viewport=dict(width=1440, height=900))
                context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base+'/') else r.abort())
                page = context.new_page()
                page.set_default_timeout(6000)
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
                page.goto('/#home')
                yield page, context.request, errors, []
            finally:
                browser.close()
    finally:
        if proc.poll() is None:
            proc.terminate()
        proc.wait(timeout=10)

# Only the external inspection and recorder are stand-ins. Exercise the real
# group and review controllers, source promotion, editor and media concatenation.
INJECT = r"""
if(process.env.CLIPVERSE_TEST_RUN && /^live-review-ui-[a-f0-9]+$/.test(process.env.CLIPVERSE_TEST_RUN)){
 const live=require(process.cwd()+'/lib/live-five'),register=live.register;
 live.register=(app,opts)=>{
  opts.limit=()=>1;
  opts.inspect=async url=>{
   const name=url.split('/').pop();
   return {meta:{broadcastId:name==='mirror'?'sample':name,liveStatus:name==='asleep'?'offline':'live'},raw:{}};
  };
  opts.launch=m=>{
   const now=Date.now();
   opts.monitors.set(m.id,new AbortController());
   opts.save('monitor',{...m,status:'live',startedAt:now,lastSegmentAt:now,captureId:'fixture',
    capturedSeconds:104,analyzedSeconds:96,scans:1,meta:{creator:'sample',broadcastId:'sample'}});
  };
  return register(app,opts);
 };
}
"""

SEED = r"""
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const run=process.env.CLIPVERSE_TEST_RUN;
if(!/^live-review-ui-[a-f0-9]+$/.test(run))throw Error('Isolated test only');
const DATA=path.resolve('test-output',run,'api'),stage=path.join(DATA,'tmp','live-analysis'),dir=path.join(DATA,'live-context');
for(const p of [stage,dir])fs.mkdirSync(p,{recursive:true});
const id=randomUUID(),file=path.join(stage,id+'.mp4'),media=require('./lib/media');
const db=new (require('node:sqlite').DatabaseSync)(path.join(DATA,'clipverse.sqlite'));
db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL)');
const all=k=>db.prepare('SELECT body FROM records WHERE kind=?').all(k).map(x=>JSON.parse(x.body));
const save=(kind,o)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(o.id,kind,JSON.stringify(o));
(async()=>{
 await media.run(['-f','lavfi','-i','testsrc=size=320x180:rate=8','-f','lavfi','-i','anullsrc=r=16000:cl=mono',
  '-t','104','-pix_fmt','yuv420p','-c:v','libx264','-threads','1','-preset','ultrafast','-g','8','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file);
 const s={id,file,temporary:true,name:'Synthetic stream',creator:'sample',platform:'Twitch',media:info,created:new Date().toISOString(),
  liveWindow:{captureId:'fixture',monitorId:'example',start:208,end:312,estimatedStartedAt:Date.now()-104000}};
 const hints=Array.from({length:13},(_,i)=>({start:i*8,end:i*8+7,peak:i*8+3,rank:98-i,reason:'Test',quote:'Take '+i}));
 s.transcript=hints.map((h,i)=>({
  start:h.start+.2,end:h.start+4,text:h.quote,timing:i===0?'energy':'duration',quality:.96,
  words:[{start:h.start+.2,end:h.start+1.6,text:'Take'},{start:h.start+1.7,end:h.start+4,text:String(i)}]
 }));
 s.transcript[1].text='My delivery code is 482715';
 require('./lib/live-review').shelf({db,DATA,save,all}).collect(s,hints);
 const parts=Array.from({length:5},(_,i)=>{
  const name=id+'-part-00000'+i+'.mp4';
  fs.linkSync(file,path.join(dir,name));
  return {file:name,start:104*i,end:104*(i+1)};
 });
 save('live-context',{id:'context-'+id,sources:[id],parts,start:208,end:312,edge:520,open:false});
 db.close();
})().catch(err=>{console.error(err);process.exit(1)});
"""


def play(card, start):
    observed = card.locator('video').evaluate("""async (video,start)=>{
      video.muted=true;
      await video.play();
      const deadline=performance.now()+4000;
      while((video.currentTime<start+.1||video.seeking)&&performance.now()<deadline)
        await new Promise(resolve=>setTimeout(resolve,35));
      video.pause();
      return [video.currentTime,video.videoWidth,video.readyState];
    }""", start)
    assert start + .09 < observed[0] < start + 7 and observed[1] == 320 and observed[2] >= 2, observed


def live(page):
    if page.evaluate('location.hash==="#edit"'):
        page.locator('a[href="#library"]:visible').first.click()
    page.locator('a[href="#live"]:visible').first.click()
    page.locator('#reviewCards article').first.wait_for()


def test_group(page, api):
    field = page.locator('#liveUrl')
    field.fill('sample')
    page.locator('#start5').click()
    page.evaluate('async()=>{await freshState(); await liveChannels.refresh()}')
    page.locator('#channels5 [data-state=live]').wait_for()
    original = api.get('/api/live-five').json()
    value = 'https://www.twitch.tv/Sample, @asleep, mirror, busy'
    field.fill(value)
    page.evaluate('async()=>{await freshState();await liveChannels.refresh()}')
    assert field.input_value() == value
    page.reload()
    assert field.input_value() == value
    page.locator('#start5').click()
    page.locator('#channels5 [data-name="busy"]').wait_for()
    page.evaluate('async()=>{await freshState();await liveChannels.refresh()}')
    result = api.get('/api/live-five').json()
    rows = {r['name']: r for r in result['channels']}
    assert result['run'] == original['run'] and result['recording'] == 1
    assert len(rows) == len(result['names']) == 4 and rows['asleep']['state'] == 'offline'
    assert rows['mirror']['monitorId'] == rows['sample']['monitorId'] == original['channels'][0]['monitorId']
    assert rows['busy']['state'] == 'waiting'
    assert 'gedeelde uitzending' in page.locator('#channels5').inner_text()
    assert 'limiet bereikt' in page.locator('#channels5').inner_text()
    print('Group, input retention, shared monitor, offline and full slot passed')


def run(session=isolated_session):
    WORK.mkdir(parents=True)
    preload = WORK / 'inject.cjs'
    preload.write_text(INJECT, encoding='utf8')
    subprocess.run(['node', '-e', SEED], cwd=ROOT, env=dict(os.environ, CLIPVERSE_TEST_RUN=RUN),
                   check=True, timeout=25, creationflags=subprocess.CREATE_NO_WINDOW)
    os.environ['NODE_OPTIONS'] = '--require="' + preload.as_posix() + '"'
    with session(RUN, seed=False) as (page, api, errors, urls):
        live(page)
        test_group(page, api)
        cards = page.locator('#reviewCards article')
        assert cards.count() == 12 and '13 momenten' in page.locator('#reviewPages').inner_text()
        assert 'Controleer de woorden' in cards.first.inner_text() and 'Take 0' not in cards.first.inner_text()
        assert 'privégegevens' in cards.nth(1).inner_text() and '482715' not in cards.nth(1).inner_text()
        assert 'Automatisch herkend' in cards.nth(2).inner_text() and 'Take 2' in cards.nth(2).inner_text()
        raw = api.get('/api/live-review').json()
        assert len(raw) == 13 and all(not row['quote'] for row in raw) and raw[1]['sensitive']
        assert '482715' not in str(raw)
        for i in range(4):
            play(cards.nth(i), i * 8)
        page.locator('#reviewPages button').last.click()
        page.locator('#reviewCards article', has_text='Take 12').wait_for()
        play(cards.first, 96)
        print('Five playable moments including page two passed')
        with page.expect_response('**/keep') as response:
            cards.first.locator('button.primary').click()
        clip = response.value.json()['draftId']
        page.wait_for_function('location.hash==="#edit"&&cvEditor.video.readyState>=2')
        page.locator('button[data-tool="title"]').click()
        page.locator('[data-title-mode="on"]').click()
        page.locator('[data-setting="hook"]').fill(MARK)
        with page.expect_response(lambda r: '/api/live-context/' in r.url and r.request.method=='POST', timeout=15000) as response:
            page.get_by_role('button', name='Kopie met langere bron').click()
        result = response.value.json()
        assert result['offset'] == 208 and result['context']['status'] == 'complete', result
        copy = result['clipId']
        page.wait_for_function('id=>cvEditor.currentClip()?.id===id&&cvEditor.video.duration>519', arg=copy)
        page.locator('a[href="#library"]:visible').first.click()
        with page.expect_response('**/favorite'):
            page.locator('#library [data-favorite="'+clip+'"]').click()
        page.reload()
        page.locator('#library [data-favorite="'+clip+'"][aria-pressed=true]').wait_for()
        drafts = {clip: 96}
        for start in [0, 8, 16]:
            live(page)
            with page.expect_response('**/keep') as response:
                cards.first.locator('button.primary').click()
            draft = response.value.json()['draftId']
            drafts[draft] = start
            page.wait_for_function('id=>location.hash==="#edit"&&cvEditor.currentClip()?.id===id&&cvEditor.video.readyState>=2', arg=draft)
        assert len(drafts) == 4
        assert not errors, errors
        print('Kept four distinct cuts, edited, extended to 520 s and favorited; reload passed')
    with session(RUN, seed=False) as (page, api, errors, urls):
        state = api.get('/api/state').json()
        saved = {c['id']:c for c in state['clips']}
        assert saved[clip]['favorite'] and saved[copy]['hook'] == saved[clip]['hook'] == MARK
        assert saved[copy]['start'] == saved[clip]['start'] + 208
        assert {k:saved[k]['start'] for k in drafts} == drafts
        assert len({saved[k]['sourceId'] for k in drafts}) == 1
        live(page)
        assert page.locator('#reviewCards article').count() == 9
        play(page.locator('#reviewCards article').nth(4),56)
        assert not errors, errors
        print('Independent restart preserved edit, favorite and remaining reviews; playback passed')


if __name__ == '__main__':
    print(RUN)
    if os.environ.get('CLIPVERSE_LIVE_HARNESS') == '1':
        from harness import session
        run(session)
    else:
        run()
