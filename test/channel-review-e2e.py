"""Check the real preflight dialog on synthetic files, offline. No user DB or account."""
import json
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
SETUP = r"""
'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict');
const path=require('node:path');
const {register}=require('./lib/preflight');
const publishedAt='2026-03-19T13:15:00Z',id='old',file='clip-c-1.mp4';
const text='then the mailman arrived at the front of the store';
const db={source:[{id:'s',creator:'Artist'}],preflight:[],evidence:[],post5:[],clip:[
 {id:'c',revision:1,sourceId:'s',start:2,end:40,title:'New scene',captions:[{start:10,end:22,text}],
  storyEdit:{reason:'Check the comparison',cuts:1},layers:[{id:'story-a',enabled:true,kind:'text',at:0,duration:3},{id:'story-b',enabled:true,kind:'text',at:11,duration:2}],
  export:{file,revision:1,sourceSegments:[{start:2,end:40}]}},
 {id,revision:1,sourceId:'s',start:10,end:23,title:'Older project - never display',captions:[{start:10,end:22,text}],
  export:{revision:1,media:{duration:13},sourceSegments:[{start:10,end:23}]}}
]};
const base={platform:'tiktok',publishedAt,withoutExport:true,snapshots:[{visibility:'public'}]};
for(let n=0;n<27;n++){
 const video='history-'+n;
 db.evidence.push({...base,video});
 if(n<9)db.post5.push({platform:'tiktok',video,clip:n?'other-'+n:id,published:Date.parse(publishedAt),views:12});
 if(n&&n<9)db.clip.push({...db.clip[1],id:'other-'+n,sourceId:'s'+n,captions:[{start:1,end:3,text:'we bought a few towels'}],start:1,end:3,export:{revision:1,sourceSegments:[{start:1,end:3}],media:{duration:2}}});
}
(async()=>{
 const DATA=process.argv[1];assert.ok(DATA);
 await fs.mkdir(path.join(DATA,'exports'));
 await fs.writeFile(path.join(DATA,'exports',file),'Test fixture');
 let getReport;
 const all=k=>structuredClone(db[k]||[]);
 register({get:(_url,fn)=>getReport=fn,post:()=>{}},{DATA,all,get:(id,kind)=>all(kind).find(r=>r.id===id),
 save(){throw Error('Unexpected write')},media:{probe:async()=>({duration:38,width:360,height:640,audio:true})},overlay:{inspect:async()=>[]}});
 const inspect=async()=>{
  let result,status=200;
  await getReport({params:{id:'c'}},{set(){},status(s){status=s;return this},json(r){result=r}});
  assert.equal(status,200,result.error);
  return result;
 };
 const previous=await inspect();
 const archive=previous.reports.tiktok.channel.archive;
 assert.equal(archive.total,27);assert.equal(archive.inspected,9);assert.equal(archive.possible.length,1);
 db.preflight.push({clipId:id,platform:'tiktok',created:publishedAt,revision:1,items:[],stamp:'old-stamp',story:{title:'Verified story',segments:[{start:10,end:23}],sourceId:'s',dialogue:text}});
 db.evidence.push({...base,withoutExport:false,revision:1,clipId:id,video:'export-A',stamp:'old-stamp'});
 const linked=await inspect();
 assert.equal(linked.reports.tiktok.channel.rows[0].evidence.excerpt,1);
 db.post5.length=0;
 db.evidence=db.evidence.filter(p=>p.withoutExport);
 const unknown=await inspect();
 assert.equal(unknown.reports.tiktok.channel.archive.inspected,0);
 console.log(JSON.stringify({previous,linked,unknown}));
})().catch(err=>{console.error(err);process.exitCode=1});
"""


def fixture():
    with tempfile.TemporaryDirectory() as data:
        raw = subprocess.check_output(['node', '-e', SETUP, data], cwd=ROOT)
    return json.loads(raw)


def run():
    data = fixture()
    data['previous']['twitchCuts'] = {'vod':'2971388893', 'ranges':[{'start':2030.016,'end':2033.25}]}
    # The synthetic video supplies a valid metadata response without decoding real footage.
    with tempfile.TemporaryDirectory() as folder:
        mp4 = Path(folder) / 'silent.mp4'
        subprocess.run([str(ROOT/'data/tools/ffmpeg.exe'), '-nostdin', '-loglevel', 'error', '-f', 'lavfi',
                        '-i', 'color=black:s=64x96:r=1:d=1', '-c:v', 'libx264', '-threads', '1', str(mp4)], check=True)
        content = mp4.read_bytes()
    styles = re.findall('<link rel="stylesheet" href="(/[^"]+\\.css)"', (PUBLIC / 'index.html').read_text('utf8'))
    assert '/preflight.css' in styles
    html = '<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    html += ''.join('<link rel="stylesheet" href="'+sheet+'">' for sheet in styles)
    html += '<body><script src="/preflight.js"></script></body></html>'
    failures, writes = [], []
    current = 'previous'

    def intercept(route):
        u = urlparse(route.request.url)
        if route.request.method != 'GET' or u.netloc != 'clipverse.invalid':
            writes.append((route.request.method, u.netloc))
            return route.abort()
        if u.path == '/':
            return route.fulfill(content_type='text/html', body=html)
        if u.path == '/api/preflight/c':
            return route.fulfill(json=data[current])
        if u.path == '/api/clips/c/video':
            return route.fulfill(content_type='video/mp4', body=content)
        if u.path in styles or u.path == '/preflight.js':
            return route.fulfill(path=PUBLIC/u.path[1:])
        return route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True, args=[
            '--disable-background-networking', '--disable-gpu', '--disable-extensions', '--renderer-process-limit=1'])
        try:
            page = browser.new_page(viewport=dict(width=320, height=800), service_workers='block')
            page.set_default_timeout(4500)
            page.route('**/*', intercept)
            page.on('pageerror', lambda e: failures.append(str(e)))
            # Use a private test double. Never write to the system clipboard.
            page.add_init_script("""Object.defineProperty(navigator,'clipboard',{value:{
                writeText: async url=>{window.testCopied=url}
            }})""")
            page.goto('http://clipverse.invalid/')
            dialog = page.locator('dialog.cv-preflight')
            for size in (320,390,1366):
                page.set_viewport_size(dict(width=size, height=800))
                for current in ('previous','linked','unknown'):
                    page.evaluate("()=>window.cvPreflight.open('c')")
                    page.wait_for_function("document.querySelector('.cv-preflight video')?.readyState >= 1")
                    assert 'TikTok wacht' in dialog.inner_text()
                    source = dialog.locator('summary:visible').filter(has_text='Bron en montage')
                    source.click()
                    cuts = dialog.locator('summary:visible').filter(has_text='Twitch-opname')
                    if current == 'previous':
                        cuts.click()
                        assert '00:33:50' in dialog.inner_text()
                        dialog.get_by_role('button',name='Kopieer link',exact=True).click()
                        assert page.evaluate('window.testCopied') == 'https://www.twitch.tv/videos/2971388893?t=00h33m50s'
                        assert dialog.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
                    else:
                        assert not cuts.count()
                    source.click()
                    detail = dialog.locator('summary:visible').filter(has_text='Eigen bijdrage').first
                    detail.click()
                    basis = dialog.locator('.pf-basis:visible')
                    assert basis.input_value() == 'unknown'
                    assert dialog.get_by_role('button',name='Neem voorbeeld en tijdvak over').is_visible()
                    detail.click()
                    summary = dialog.locator('summary:visible').filter(has_text='Kanaal vergelijken')
                    summary.click()
                    panel = summary.locator('..')
                    details = panel.inner_text()
                    assert 'Older project' not in details
                    if current == 'unknown':
                        assert '0 van 27' in details and 'overlap onbekend' in details, details
                        assert 'Mogelijk eerder gebruikt' not in dialog.inner_text()
                    else:
                        assert '9 van 27' in details and 'history-0' in details, details
                        assert 'Mogelijk eerder gebruikt' in dialog.inner_text()
                        assert '100% van de kortere montage' in details if current=='linked' else 'oude montage' in details
                    for node in (dialog,panel):
                        assert node.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1'),(size,current)
                    for name in ('YouTube Shorts','Instagram Reels'):
                        dialog.get_by_role('button',name=name,exact=True).click()
                        visible = dialog.inner_text()
                        assert 'history-0' not in visible and 'Mogelijk eerder gebruikt' not in visible
                        assert '100% van de kortere montage' not in visible
                    dialog.get_by_role('button',name='Sluiten',exact=True).click()
                    dialog.wait_for(state='detached')
                print('PASS',size,'historical lead, signed excerpt and unknown, all platforms')
            assert not writes and not failures, (writes,failures)
        finally:
            browser.close()


if __name__ == '__main__':
    run()
