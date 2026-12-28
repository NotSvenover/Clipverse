"""Exercise the local transcript route and a two-cue correction on synthetic audio."""
from pathlib import Path
import runpy
import subprocess

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))

# The shared harness has already created a unique, silent six-second project.
# Seed its recognition results directly. No application write route for ASR
# metadata is needed for a test.
SETUP = r"""
const [run,id,action]=process.argv.slice(1);
if(!/^caption-ui-[0-9a-f]{12}$/.test(run))throw Error('Missing fixture');
const db=new (require('node:sqlite').DatabaseSync)('test-output/'+run+'/api/clipverse.sqlite');
const get=(id,kind)=>JSON.parse(db.prepare('SELECT body FROM records WHERE id=? AND kind=?').get(id,kind).body);
const save=(kind,item)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(item.id,kind,JSON.stringify(item));
const clip=get(id,'clip'),source=get(clip.sourceId,'source');
if(source.name!=='Synthetic.mp4')throw Error('Wrong source');
if(action==='private'){
 source.sensitive=true;
 save('source',source);
}else{
 const row=(start,text,flag)=>{
  const words=text.split(' ').map((word,i)=>({text:word,start:start+i*.15,end:start+i*.15+.13,
   ...(i===flag?{checkText:true}:{})}));
  return {start,end:words.at(-1).end,text,words,timing:'aligned',speaker:'S'};
 };
 const captions=[row(1.65,'A Solvane A.X.',2),row(2.10,'Earix appeared.'),
  row(2.50,'This Earix works.'),row(3.1,'The Earux returned.',1),row(4.1,'An Earux?')];
 const job={id:'synthetic-name-job',sourceId:source.id,type:'analysis',status:'done',clipIds:[clip.id],events:[]};
 source.transcriptJobId=job.id;
 source.transcript=[row(.1,'Earlier a Solvane Arux appeared.'),...captions];
 Object.assign(clip,{analysisJobId:job.id,start:1.5,end:5.2,segments:[{start:1.5,end:5.2}],captions,captionFlow:'focus'});
 save('source',source);save('clip',clip);save('job',job);
}
db.close();
"""


def exercise(page, api, clip_id, _):
    def seed(action):
        subprocess.run(['node', '-e', SETUP, base['RUN'], clip_id, action], cwd=base['ROOT'],
                       check=True, creationflags=base['FLAGS'], timeout=10)

    def open_editor():
        page.goto('/#home', wait_until='networkidle')
        page.wait_for_function('window.cvEditor && state.clips.length===1')
        page.evaluate('id=>studioOpen(id)', clip_id)
        page.wait_for_function('window.cvEditor?.currentClip()?.id && cvEditor.video.readyState>=2')
        button = page.locator('[data-tool="caption"]')
        if button.get_attribute('aria-pressed') != 'true':
            button.click()

    def rows():
        return page.evaluate('cvEditor.activeDraft().captions')

    seed('start')
    route = '/api/clips/' + clip_id + '/name-evidence'
    before = api.get('/api/state').json()['clips'][0]['captions']
    result = api.get(route)
    assert result.ok and result.headers['cache-control'] == 'no-store'
    assert result.json()['models'][0]['name'] == 'Arux'
    assert api.get(route + '?timing=1').json() == result.json()
    assert 'Earlier' not in result.text() and 'appeared' not in result.text()
    assert api.get('/api/state').json()['clips'][0]['captions'] == before
    open_editor()
    card = page.locator('#nameReview')
    card.wait_for()
    accept = card.locator('.nameUse')
    assert '1 van 4' in card.inner_text() and 'A.X. Earix → Arux' in card.inner_text()
    assert 'Spraakherkenning' in card.inner_text() and 'Solvane Arux' in card.inner_text()
    assert 'Woordgrens geschat' in card.inner_text() and accept.inner_text() == 'Voeg samen'
    page.evaluate('()=>cvEditor.editDoc(doc=>{doc.segments[0].end=2.9})')
    assert card.is_hidden() and rows() == before
    page.locator('#undoEdit').click()
    card.wait_for()
    assert '1 van 4' in card.inner_text()
    for width in (1440, 390, 320):
        page.set_viewport_size(dict(width=width, height=890))
        assert card.evaluate('e=>e.scrollWidth<=e.clientWidth+1') and accept.bounding_box()['height'] >= 44
        card.screenshot(path=str(base['OUT'] / f'model-{width}.png'))
    page.evaluate("""() => {
      window.audition=[];
      for (const event of ['playing','timeupdate','pause','seeked','error']) {
        cvEditor.video.addEventListener(event,()=>audition.push([event,cvEditor.video.currentTime]));
      }
    }""")
    card.locator('.nameListen').click()
    try:
        page.wait_for_function('audition.some(e=>e[0]==="playing") && cvEditor.video.paused && '
                               'Math.abs(cvEditor.video.currentTime-1.95)<.02')
    except Exception:
        print(page.evaluate("[audition,document.querySelector('#previewStatus').textContent]"))
        raise
    assert page.evaluate('audition.some(e=>e[1]>=2.23)')
    assert rows() == before
    accept.click()
    after = rows()
    assert after[0]['text'] == 'A Solvane Arux' and after[1]['text'] == 'appeared.'
    assert after[0]['end'] == after[1]['start'] == before[1]['words'][0]['end']
    assert after[0]['words'][-1]['estimated'] and after[1]['words'] == before[1]['words'][1:]
    assert after[2:] == before[2:]
    assert '1 van 3' in card.inner_text() and accept.inner_text() == 'Neem over'
    page.locator('#undoEdit').click()
    assert rows() == before
    accept.click()
    assert page.evaluate('cvEditor.saveDraft()')
    page.reload(wait_until='networkidle')
    open_editor()
    card.wait_for()
    assert rows() == after and '1 van 3' in card.inner_text()
    for _ in range(3):
        accept.click()
    assert card.is_hidden() and page.evaluate('cvEditor.saveDraft()')
    stored = api.get('/api/state').json()['clips'][0]['captions']
    assert stored == rows() and stored[4]['text'] == 'An Arux?'
    assert all(w['text'] not in ['A.X.', 'Earix', 'Earux'] for c in stored for w in c['words'])
    seed('private')
    assert api.get(route).json() == {}
    assert api.get(route + '?timing=1').json() == {}


if __name__ == '__main__':
    base['run'](exercise, 'source names, guarded response, listen, join, undo, reload and independent confirmations')
