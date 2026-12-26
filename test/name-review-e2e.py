"""One source-scoped, explicitly accepted correction inside a real local project."""
from pathlib import Path
import runpy

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, words):
    def open_clip():
        page.goto('/#home', wait_until='networkidle')
        page.wait_for_function('window.cvEditor && state.clips.length===1')
        page.evaluate('id=>studioOpen(id)', clip_id)
        page.wait_for_function('window.cvEditor?.currentClip()?.id && cvEditor.video.readyState>=2')
        button = page.locator('[data-tool="caption"]')
        if button.get_attribute('aria-pressed') != 'true':
            button.click()

    def rows():
        return page.evaluate('cvEditor.activeDraft().captions')

    open_clip()
    page.evaluate("""() => {
      const row=(start)=>({start,end:start+1.6,text:'Maisen Ner on a hill.',timing:'aligned',
          words:'Maisen Ner on a hill.'.split(' ').map((text,i)=>({text,start:start+i*.3,end:start+i*.3+.26}))});
      cvEditor.editDoc(doc=>{doc.captions=[row(.26),row(2.6)]});
      cvEditor.paintEditor();
    }""")
    before = rows()
    panel = page.locator('#nameReview')
    assert panel.is_hidden()
    # Local fixture has no online metadata. Inject only a synthetic brontitel.
    supply = """()=>{source(cvEditor.currentClip().sourceId).title="Inside Mai Cener’s new workshop";cvEditor.paintEditor()}"""
    page.evaluate(supply)
    panel.wait_for()
    assert page.locator('#checkWords').is_hidden()
    assert 'Maisen Ner → Mai Cener' in panel.inner_text()
    assert 'Brontitel' in panel.inner_text() and 'Woordgrens geschat' in panel.inner_text()
    play = panel.locator('.nameListen')
    apply = panel.locator('.nameUse')
    more = panel.locator('.nameNext')
    for width in [1440,390,320]:
        page.set_viewport_size(dict(width=width,height=890))
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), width
        assert page.evaluate('document.documentElement.scrollWidth') <= width
        assert min(a.bounding_box()['height'] for a in [play,apply,more]) >= 44
        panel.screenshot(path=str(base['OUT']/f'names-{width}.png'))
    more.click()
    assert '2 van 2' in panel.inner_text()
    play.click()
    page.wait_for_function("!cvEditor.video.paused && cvEditor.video.currentTime>=2.30")
    page.wait_for_function("cvEditor.video.paused && Math.abs(cvEditor.video.currentTime-2.60)<.02")
    assert rows() == before
    # Metadata drift with an old button still on screen cannot mutate the text.
    page.evaluate("()=>{source(cvEditor.currentClip().sourceId).title='Unknown'}")
    apply.click()
    assert panel.is_hidden() and rows() == before
    page.evaluate(supply)
    more.click()
    apply.click()
    current = rows()
    assert current[0] == before[0] and current[1]['text'] == 'Mai Cener on a hill.'
    assert all(w.get('estimated') for w in current[1]['words'][:2])
    assert current[1]['words'][2:] == before[1]['words'][2:]
    assert more.is_hidden()
    page.locator('#undoEdit').click()
    assert rows() == before
    page.evaluate(supply)
    more.click()
    apply.click()
    assert page.evaluate('cvEditor.saveDraft()')
    page.wait_for_function("document.querySelector('#saveState').textContent.includes('opgeslagen')")
    after = api.get('/api/state').json()['clips'][0]['captions']
    assert after == current, (after,current)
    page.reload()
    open_clip()
    page.evaluate(supply)
    assert rows() == current and more.is_hidden()
    page.evaluate("()=>{cvEditor.editDoc(d=>d.locks={...d.locks,captions:true});cvEditor.paintEditor()}")
    assert panel.is_hidden() and rows()==current


if __name__ == '__main__':
    base['run'](exercise,'two name offers, stale evidence, play, apply, undo, save, reopen and lock')
