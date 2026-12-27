"""One source clock for pre-cue audio, manual insertion and explicit review."""
from pathlib import Path
import json
import runpy
import sqlite3

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, words):
    # Seed only the synthetic app's disposable test DB with detector evidence.
    root = base['OUT']
    assert root.parent.name == 'test-output' and root.name.startswith('caption-ui-')
    db = sqlite3.connect(root / 'api' / 'clipverse.sqlite')
    try:
        row = db.execute("select body from records where id=? and kind='clip'", [clip_id]).fetchone()
        clip = json.loads(row[0])
        clip['narrative'] = dict(gaps=[dict(kind='audio', start=.2800000000001, end=2.16),
                                       dict(kind='action', start=4.5, end=5)])
        clip['captions'] = clip['captions'][1:]
        db.execute("update records set body=? where id=? and kind='clip'", [json.dumps(clip), clip_id])
        db.commit()
    finally:
        db.close()

    def open_clip():
        page.goto('/#home', wait_until='networkidle')
        page.wait_for_function('window.cvEditor && state.clips.length===1')
        page.evaluate('id=>studioOpen(id)', clip_id)
        page.wait_for_function('window.cvEditor?.currentClip()?.id && cvEditor.video.readyState>=2')
        button = page.locator('[data-tool="caption"]')
        if button.get_attribute('aria-pressed') != 'true':
            button.click()
        page.locator('#wb-caption').wait_for()

    def flush():
        page.evaluate('window.saveBeforeRestart()')
        return api.get('/api/state').json()['clips'][0]

    page.set_viewport_size(dict(width=390, height=820))
    open_clip()
    box = page.locator('#storySpeech .cueGap')
    box.first.wait_for()
    assert box.count() == 1
    assert '0.28' in box.first.locator('small').first.inner_text()
    assert box.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    page.locator('#captionGaps').click()
    assert page.evaluate('document.activeElement.dataset.checkGap') == 'play'
    box.first.locator('[data-check-gap=play]').click()
    page.wait_for_function('!cvEditor.video.paused')
    page.wait_for_function('cvEditor.video.paused && Math.abs(cvEditor.video.currentTime-.28)<.03')
    assert flush()['revision'] == clip['revision']
    box.first.locator('summary').click()
    bounds = box.first.locator('input[type=number]')
    bounds.first.fill('0.78')
    bounds.last.fill('1.51')
    box.first.locator('input[type=text]').fill('Look here!')
    box.first.locator('[data-check-gap=add]').click()
    assert box.count() == 2
    added = flush()
    assert added['captions'][0] == dict(start=.78, end=1.51, text='Look here!', manual=True)
    assert added['captions'][1] == clip['captions'][0]
    box.first.locator('[data-check-gap=skip]').click()
    assert box.count() == 1
    first = flush()
    assert first['checkedSpeech'] == [dict(start=.2800000000001, end=.78)]
    page.locator('#undoEdit').click()
    page.wait_for_function('document.querySelectorAll("#storySpeech .cueGap").length===2')
    assert not flush().get('checkedSpeech')
    page.locator('#redoEdit').click()
    page.wait_for_function('document.querySelectorAll("#storySpeech .cueGap").length===1')
    assert flush()['checkedSpeech'] == first['checkedSpeech']
    page.reload(wait_until='networkidle')
    page.set_viewport_size(dict(width=1440, height=900))
    open_clip()
    box.first.wait_for()
    assert box.count() == 1 and '1.51' in box.first.locator('small').first.inner_text()
    box.first.locator('[data-check-gap=skip]').click()
    assert not page.locator('#captionGaps').is_visible()
    saved = flush()
    assert saved['captions'] == added['captions'] and len(saved['checkedSpeech']) == 2
    assert saved['narrative'] == clip['narrative']
    invalid = api.patch('/api/clips/' + clip_id, data={**saved, 'checkedSpeech': [dict(start=0, end=5)]})
    assert invalid.status == 400
    assert flush()['revision'] == saved['revision']


if __name__ == '__main__':
    base['run'](exercise, 'leading audio gap, trim insert, listen, dismiss, history, narrow, reload')
