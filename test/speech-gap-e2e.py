"""Local-only gap review using the editor's existing isolated source fixture."""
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
      cvEditor.editDoc(doc=>{
       doc.captions[1].start=3.7;
       Object.assign(doc.captions[0],{language:'en',end:2.9,timing:'aligned',gapAfter:{from:2.3,to:3.3}});
      });
      cvEditor.paintEditor();
    }""")
    before = rows()
    jump = page.locator('#captionGaps')
    play = page.locator('[data-check-gap=play]')
    panel = page.locator('.cueGap')
    for width in [1440,390,320]:
        page.set_viewport_size(dict(width=width,height=890))
        jump.click()
        assert play.evaluate("e=>document.activeElement===e")
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), width
        assert page.evaluate('document.documentElement.scrollWidth') <= width
        panel.screenshot(path=str(base['OUT']/f'gap-{width}.png'))
    play.click()
    page.wait_for_function("!cvEditor.video.paused && cvEditor.video.currentTime>=1.94")
    page.wait_for_function("cvEditor.video.paused && Math.abs(cvEditor.video.currentTime-2.5)<.02")
    assert rows() == before
    page.locator('[data-check-gap=skip]').click()
    assert jump.is_hidden()
    assert rows()[0]['words'] == words
    assert len(rows()) == 2
    page.locator('#undoEdit').click()
    jump.wait_for()
    assert rows() == before
    page.locator('[data-check-gap=add]').click()
    assert rows() == before
    panel.locator('input').fill('   One more time! ')
    page.locator('[data-check-gap=add]').click()
    assert jump.is_hidden()
    actual = rows()
    assert len(actual) == 3
    assert actual[1] == dict(start=2.5,end=3.5,text='One more time!',manual=True,language='en')
    assert actual[0]['end'] == 2.5 and actual[0]['words'] == words
    assert actual[2] == before[1]
    assert page.evaluate('cvEditor.saveDraft()')
    page.wait_for_function("document.querySelector('#saveState').textContent.includes('opgeslagen')")
    assert api.get('/api/state').json()['clips'][0]['captions'] == actual
    page.reload()
    open_clip()
    assert rows() == actual and jump.is_hidden()


if __name__ == '__main__':
    base['run'](exercise,'listen to gap, ignore, undo, insert, save and reload at desktop and mobile widths')
