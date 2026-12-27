"""Run with Python Playwright, Microsoft Edge and the installed Clipverse FFmpeg.

Headless only. Each run binds its own ephemeral loopback port and uses a new
test-output directory, a silent synthetic source and the actual editor API.
"""
import os
from pathlib import Path
import subprocess
from uuid import uuid4

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
RUN = 'caption-ui-' + uuid4().hex[:12]
OUT = ROOT / 'test-output' / RUN
FLAGS = (subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS) if os.name == 'nt' else 0
START = """
if(!/^caption-ui-[0-9a-f]{12}$/.test(process.env.CLIPVERSE_TEST_RUN))throw Error('Missing fixture');
const {app,db}=require('./server');
const server=app.listen(0,'127.0.0.1',()=>console.log('READY '+server.address().port));
process.stdin.resume();
process.stdin.once('end',()=>{server.closeAllConnections();server.close(()=>{db.close();process.exit(0)})});
setTimeout(()=>process.exit(1),150000).unref();
"""


def fixture(api, pattern='color=black:s=320x180:r=10:d=6'):
    source = OUT / 'input.mp4'
    subprocess.run([str(ROOT / 'data/tools/ffmpeg.exe'), '-loglevel', 'error',
                    '-f', 'lavfi', '-i', pattern,
                    '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=6', '-c:a', 'aac',
                    '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast',
                    '-movflags', '+faststart', str(source)], check=True, creationflags=FLAGS, timeout=15)
    uploaded = api.post('/api/sources', multipart={
        'video': dict(name='Synthetic.mp4', mimeType='video/mp4', buffer=source.read_bytes())
    })
    assert uploaded.ok, uploaded.text()
    draft = api.post('/api/sources/' + uploaded.json()['id'] + '/draft', data=dict(start=0, end=5))
    assert draft.ok, draft.text()
    clip_id = draft.json()['id']
    words = [dict(text=text, start=start, end=end) for text, start, end in [
        ('Take', .2, .65), ('the', .65, .95), ('red', 1, 1.4), ('card.', 1.4, 2.2)
    ]]
    words[2]['checkText'] = True
    cues = [dict(start=.2, end=2.2, text='Take the red card.', words=words),
            dict(start=2.5, end=4.5, text='Try this one.')]
    saved = api.patch('/api/clips/' + clip_id, data=dict(
        revision=1, start=0, end=5, segments=[dict(start=0, end=5)], layout='blur',
        captions=cues, captionStyle='claugh', captionFlow='reveal', captionFit=False, captionFont='Arial Black',
        captionSize=100, wordsPerGroup=4, emphasis=True, accent='FFF400',
        outputRatio='9:16', hookEnabled=False, titleMode='none'))
    assert saved.ok, saved.text()
    return clip_id, words


def exercise(page, api, clip_id, words):
    page.goto('/#home', wait_until='networkidle')
    page.wait_for_function('window.cvEditor && state.clips.length===1')
    page.evaluate('id=>studioOpen(id)', clip_id)

    def panel():
        page.wait_for_function('window.cvEditor?.currentClip()?.id && cvEditor.video.readyState>=2')
        button = page.locator('[data-tool="caption"]')
        if button.get_attribute('aria-pressed') != 'true':
            button.click()
        page.locator('#wb-caption').wait_for()

    panel()
    rows = page.locator('#captionList .cue')
    assert rows.count() == 2
    row, second = rows.nth(0), rows.nth(1)

    def expand(cue):
        if cue.locator('details').get_attribute('open') is None:
            cue.locator('summary').click()
        cue.locator('[data-field=speaker]').wait_for()

    def field(name, word=None):
        prefix = ':not([data-word])' if word is None else f'[data-word="{word}"]'
        return row.locator(prefix + '[data-field="' + name + '"]')

    def enter(control, value):
        control.fill(value)
        control.press('Tab')

    def captions():
        return page.evaluate('cvEditor.activeDraft().captions')

    def save():
        assert page.evaluate('cvEditor.saveDraft()')
        page.wait_for_function("document.querySelector('#saveState').textContent.includes('opgeslagen')")
        stored = next(c for c in api.get('/api/state').json()['clips'] if c['id'] == clip_id)
        assert stored['captions'] == captions()
        return stored['captions']

    def rendered():
        return page.evaluate("""() => {
          const doc=cvEditor.activeDraft();
          const {ass,preview}=clipverseCaptions.captionsFor({...doc,start:0,end:5});
          return {ass,preview};
        }""")

    def colors(at):
        page.evaluate('t=>cvEditor.seek(t)', at)
        page.wait_for_function('t=>!cvEditor.video.seeking && cvEditor.video.readyState>=2 && '
                               'Math.abs(cvEditor.video.currentTime-t)<.03', arg=at)
        return page.evaluate("""() => {
          cvEditor.drawFrame();
          const c=cvEditor.canvas;
          const rgb=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          let white=0,yellow=0;
          for(let i=0;i<rgb.length;i+=4){
            if(rgb[i]>200&&rgb[i+1]>200){
              if(rgb[i+2]>200)white++;
              if(rgb[i+2]<50)yellow++;
            }
          }
          return [white,yellow];
        }""")

    # Upgrade a legacy clip explicitly and compare canvas and actual encoded pixels.
    flow = page.locator('[data-setting="captionFlow"]')
    assert flow.input_value() == 'reveal'
    for _ in range(3):
        collapsed = flow.locator('xpath=ancestor::details[not(@open)]/summary')
        if not collapsed.count():
            break
        collapsed.first.click()
    fit = page.locator('[data-setting="captionFit"]')
    assert fit.is_visible() and not fit.is_checked()
    fit.check()
    page.wait_for_function("cvEditor.activeDraft().captionFit===true")
    flow.select_option('focus')
    page.wait_for_function("cvEditor.activeDraft().captionFlow==='focus'")
    gate = page.locator('[data-setting="captionCheckText"]')
    assert gate.is_visible() and gate.is_checked()
    assert colors(1.2)[1] == 0
    assert colors(.8)[1] > 100 and colors(1.6)[1] > 100
    # Deliberately enable the original highlight on every measured timestamp.
    gate.uncheck()
    page.wait_for_function("cvEditor.activeDraft().captionCheckText===false")
    timeline = rendered()['preview']
    assert all(not e.get('reserve') for e in timeline), timeline
    times = [.4, .8, 1.2, 1.6]
    for at in times:
        white, yellow = colors(at)
        assert white > 100 and yellow > 100, (at, white, yellow)
    save()
    stored = api.get('/api/state').json()['clips'][0]
    assert stored['captionFlow'] == 'focus' and stored['captionFit'] is True
    request = api.post('/api/clips/'+clip_id+'/export', data=dict(revision=stored['revision']))
    assert request.ok, request.text()
    for _ in range(140):
        state = api.get('/api/state').json()
        job = next(item for item in state['jobs'] if item['id']==request.json()['id'])
        assert job['status'] in ['running','queued','done'], job.get('error')
        if job['status']=='done':
            break
        page.wait_for_timeout(250)
    else:
        raise AssertionError('Export did not finish')
    movie = OUT / 'api' / 'exports' / state['clips'][0]['export']['file']
    assert movie.is_file()
    locations = []
    for at in times:
        frame = subprocess.run([str(ROOT/'data/tools/ffmpeg.exe'), '-nostdin', '-loglevel', 'error',
                                '-ss',str(at),'-threads','1','-i',str(movie),'-frames:v','1',
                                '-filter_threads','1','-vf','scale=360:640','-pix_fmt','rgb24',
                                '-f','rawvideo','pipe:1'], check=True, stdout=subprocess.PIPE,
                               creationflags=FLAGS, timeout=15).stdout
        assert len(frame)==360*640*3
        whites = 0
        hot = []
        for i in range(0,len(frame),3):
            r,g,b = frame[i:i+3]
            if min(r,g)>170:
                if b>180:
                    whites+=1
                elif b<80:
                    hot.append((i//3%360,i//1080))
        assert whites>40 and len(hot)>40, (at,whites,len(hot))
        locations.append(tuple(round(sum(vals)/len(hot)) for vals in zip(*hot)))
    assert len(set(locations))==4, locations
    print('Active word centres in the rendered MP4 at',times,locations)
    page.reload(wait_until='networkidle')
    panel()
    assert flow.input_value() == 'focus'
    assert not gate.is_checked()
    assert rendered()['preview']==timeline
    # Facecam placement uses the same scene resolution as preview and ASS.
    def open_style():
        for _ in range(3):
            collapsed = flow.locator('xpath=ancestor::details[not(@open)]/summary')
            if not collapsed.count():
                break
            collapsed.first.click()

    open_style()
    game = page.locator('#captionInGame')
    boundary = page.locator('#captionPositionReset')
    assert not game.is_visible()
    page.evaluate("""() => cvEditor.editDoc(doc=>{
       doc.layout='camera';doc.gameTop=false;doc.titleStyle='vault';
       doc.titleY=768;doc.hook='';doc.hookEnabled=false;doc.captionBottom=0;
    })""")
    game.wait_for()
    assert boundary.inner_text() == 'Op de grens'
    assert all('540,768)' in x['text'] for x in rendered()['preview'])
    for width in (320, 390, 1440):
        page.set_viewport_size(dict(width=width, height=900))
        game.scroll_into_view_if_needed()
        assert game.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.offsetHeight>=44')
        assert boundary.evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.offsetHeight>=44')
    game.click()
    assert all('540,1196)' in x['text'] for x in rendered()['preview'])
    assert game.get_attribute('aria-pressed') == 'true'
    save()
    page.reload(wait_until='networkidle')
    panel()
    open_style()
    assert page.evaluate('cvEditor.activeDraft().captionBottom') == 724
    assert game.get_attribute('aria-pressed') == 'true'
    boundary.click()
    assert all('540,768)' in x['text'] for x in rendered()['preview'])
    page.evaluate("""() => cvEditor.editDoc(doc=>{
      doc.layout='blur';doc.captionBottom=0;
    })""")
    assert not game.is_visible()
    save()
    jump = page.locator('#checkWords')
    assert jump.inner_text() == 'Controleer 1 woord'
    # The short audition can finish before the test runner regains the CPU.
    # Require real decoded playback and the exact return position in that order.
    page.evaluate("""() => {
      window.auditionStarted = false
      cvEditor.video.addEventListener('playing', () => { window.auditionStarted = true }, {once:true})
    }""")
    jump.click()
    page.wait_for_function('window.auditionStarted && cvEditor.video.paused && Math.abs(cvEditor.video.currentTime - 1)<.02')
    assert row.locator('.checkText [data-field=text]').input_value() == 'red'
    assert row.locator('.checkText .cuePlay').inner_text() != 'Stop'
    row.locator('[data-confirm-spelling="2"]').click()
    assert not jump.is_visible()
    assert 'checkText' not in captions()[0]['words'][2]
    page.locator('#undoEdit').click()
    page.wait_for_function('cvEditor.activeDraft().captions[0].words[2].checkText')
    assert jump.is_visible()
    expand(row)
    assert row.locator('.cueWord').count() == 4
    # Auditioning is bounded on both sides. A second click stops playback
    # without mutating the draft, its word times or the undo stack.
    original = captions()
    listen = row.locator('[data-listen-word="2"]')
    assert listen.inner_text() == 'Luister'
    listen.click()
    page.wait_for_function('!cvEditor.video.paused && cvEditor.video.currentTime>=.45')
    page.wait_for_function('cvEditor.video.paused && Math.abs(cvEditor.video.currentTime - 1)<.02')
    assert listen.inner_text() != 'Stop'
    assert captions() == original
    phrase = row.locator('[data-listen]:not([data-listen-word])')
    phrase.click()
    page.wait_for_function('!cvEditor.video.paused')
    phrase.click()
    page.wait_for_function('cvEditor.video.paused')
    assert phrase.inner_text() != 'Stop'
    assert captions() == original
    enter(field('speaker'), 'Dana')
    assert 'Dana' in row.locator('summary').inner_text()
    enter(field('text', 2), 'blue')
    assert not jump.is_visible() and row.locator('.checkText').count()==0
    assert field('text').input_value() == 'Take the blue card.'
    assert captions()[0]['words'][3] == words[3]
    enter(field('start', 2), '0.8')
    assert captions()[0]['words'][2]['start'] == 1
    assert float(field('start', 2).input_value()) == 1
    enter(field('start', 2), '1.08')
    enter(field('end', 2), '1.35')
    field('wordsPerGroup').select_option('3')
    field('emphasis').select_option('no')
    field('emphasis', 2).select_option('yes')
    field('breakBefore', 2).check()
    row.locator('button[data-word="2"]').click()
    page.wait_for_function('Math.abs(cvEditor.video.currentTime-1.08)<.03')
    assert captions()[0]['words'][2] == dict(text='blue', start=1.08, end=1.35,
                                            emphasis=True, breakBefore=True)
    assert captions()[0]['wordsPerGroup'] == 3
    before = rendered()
    assert 'Dana' not in before['ass']
    active = next(c for c in before['preview'] if c['from'] == 1.08)
    assert 'BLUE' in active['text'] and 'TAKE' not in active['text']
    assert r'\1c&H00F4FF&' in active['text']
    assert r'\1c&H' not in before['preview'][0]['text']
    page.locator('#undoEdit').click()
    page.wait_for_function('!cvEditor.activeDraft().captions[0].words[2].breakBefore')
    page.locator('#redoEdit').click()
    page.wait_for_function('cvEditor.activeDraft().captions[0].words[2].breakBefore===true')
    assert rendered() == before
    expand(second)
    assert 'Alleen zinstijden' in second.locator('summary').inner_text()
    second.locator('[data-estimate]').click()
    assert 'Timing geschat' in second.locator('summary').inner_text()
    assert second.locator('.cueWord .cueEstimate').count() == 3
    enter(field('text'), 'Take blue card.')
    assert captions()[0]['words'] == [words[0], dict(text='blue', start=1.08, end=1.35,
                                                    emphasis=True, breakBefore=True), words[3]]
    enter(field('text'), 'Take this blue card.')
    assert captions()[0]['words'][1]['estimated'] is True
    assert 'Timing geschat' in row.locator('summary').inner_text()
    saved = save()
    output = rendered()
    normal, accent, after = colors(.4), colors(1.2), colors(1.37)
    assert normal[0] > 100 and not normal[1], normal
    assert accent[1] > 100, accent
    assert after[0] > 100 and not after[1], after
    page.reload(wait_until='networkidle')
    panel()
    expand(row)
    assert field('speaker').input_value() == 'Dana'
    assert field('wordsPerGroup').input_value() == '3'
    assert field('emphasis').input_value() == 'no'
    assert field('emphasis', 2).input_value() == 'yes'
    assert field('breakBefore', 2).is_checked()
    assert row.locator('.cueWord .cueEstimate').count() == 1
    assert captions() == saved and rendered() == output
    assert colors(1.2) == accent
    page.locator('#studioTitle').evaluate("el=>el.textContent='Review this entire long sentence from the source recording and listen again before exporting'")
    for width in (320, 390, 768, 1440, 1280):
        page.set_viewport_size(dict(width=width, height=900))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+2'), f'page overflow at {width}'
        assert row.evaluate('el=>el.scrollWidth<=el.clientWidth+1'), f'cue overflow at {width}'
    # There is no free time between "Take" and "this". A structural change
    # here must fall back to sentence timing instead of shifting speech.
    enter(field('text'), 'Take exactly this blue card.')
    assert 'words' not in captions()[0]
    assert 'Alleen zinstijden' in row.locator('summary').inner_text()
    assert row.locator('[data-estimate]').is_visible()
    page.locator('#undoEdit').click()
    page.wait_for_function('cvEditor.activeDraft().captions[0].words?.length===4')
    assert captions() == saved
    print('White and yellow pixels at 0.4, 1.2, 1.37 s:', normal, accent, after)


def run(exercise=exercise, label='speaker, word timing, overrides, undo/redo, estimates, SQLite reload, preview and ASS'):
    OUT.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, CLIPVERSE_TEST_RUN=RUN, CLIPVERSE_CPU_ONLY='1')
    process = subprocess.Popen(['node', '-e', START], cwd=ROOT, env=env, stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, text=True, creationflags=FLAGS)
    try:
        line = next(line for line in process.stdout if line.startswith('READY '))
        base = 'http://127.0.0.1:' + str(int(line.split()[1]))
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='msedge', headless=True,
                                         args=['--disable-background-networking', '--mute-audio', '--disable-gpu'])
            try:
                context = browser.new_context(base_url=base, viewport=dict(width=1440, height=900))
                context.route('**/*', lambda route: route.continue_()
                              if route.request.url.startswith(base + '/') else route.abort())
                page = context.new_page()
                page.set_default_timeout(7000)
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
                exercise(page, context.request, *fixture(context.request))
                assert not errors, errors
                print('PASS', RUN, label)
            finally:
                browser.close()
    finally:
        process.stdin.close()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait(timeout=5)


if __name__ == '__main__':
    run()
