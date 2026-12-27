"""Source-specific dictionary, with silent synthetic footage on an isolated loopback port."""
import json
from pathlib import Path
import runpy

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, _):
    def open_editor(id):
        page.goto('/#home', wait_until='networkidle')
        page.evaluate('()=>refresh()')
        page.wait_for_function('id=>window.cvEditor && state.clips.some(c=>c.id===id)', arg=id)
        page.evaluate('id=>studioOpen(id)', id)
        page.wait_for_function('id=>cvEditor.currentClip()?.id===id && cvEditor.video.readyState>=2', arg=id)
        tool = page.locator('[data-tool="caption"]')
        if tool.get_attribute('aria-pressed') != 'true':
            tool.click()

    def rows():
        return page.evaluate('cvEditor.activeDraft().captions')

    def stored():
        return next(c for c in api.get('/api/state').json()['clips'] if c['id'] == clip_id)

    def toggle_list():
        if not panel.evaluate('e=>e.open'):
            panel.locator('summary').click()

    def remove(confirmed):
        page.once('dialog', lambda d: d.accept() if confirmed else d.dismiss())
        panel.locator('[data-remove-name="0"]').click()

    original = stored()
    requests = []
    page.on('request', lambda r: requests.append((r.method, r.url, r.post_data)))
    open_editor(clip_id)
    panel = page.locator('#wb-caption #nameGlossary')
    card = page.locator('#nameReview')
    name, heard = panel.locator('#glossaryName'), panel.locator('#glossaryHeard')
    save, cancel = panel.locator('.nameSave'), panel.locator('.nameCancel')
    msg = panel.locator('[role=status]')
    before = rows()
    key = 'clipverse-names-v1:' + original['sourceId']
    raw = lambda: page.evaluate('k=>localStorage.getItem(k)', key)
    assert panel.is_visible() and card.is_hidden() and raw() is None
    row = page.locator('#captionList .cue').first
    row.locator('summary').click()
    word = row.locator('[data-add-name="2"]')
    word.click()
    assert name.input_value() == heard.input_value() == 'red'
    assert raw() is None and rows() == before
    name.fill('Zea')
    save.click()
    assert 'red → Zea' in card.inner_text() and 'Eigen woordenlijst' in card.inner_text()
    assert rows() == before and stored()['revision'] == original['revision']
    assert json.loads(raw()) == dict(sourceId=original['sourceId'], entries=[dict(name='Zea', heard='red')])
    toggle_list()
    for width in (1440, 390, 320):
        page.set_viewport_size(dict(width=width, height=920))
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1') and page.evaluate('document.documentElement.scrollWidth') <= width
        assert row.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        for action in (save, panel.locator('[data-edit-name="0"]'), panel.locator('[data-remove-name="0"]'), word):
            assert action.bounding_box()['height'] >= 44, (width, action)
        panel.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        panel.screenshot(path=str(base['OUT'] / f'glossary-{width}.png'))
    # Failure and cancellation must not lose the saved list or the typed value.
    name.fill('Zea')
    save.click()
    assert 'al in de lijst' in msg.inner_text() and name.input_value() == 'Zea'
    cancel.click()
    panel.locator('[data-edit-name="0"]').click()
    name.fill('Zev')
    page.evaluate("""() => {
      window.originalStorageSet=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value) {
        if (key.startsWith('clipverse-names-')) throw new Error('test quota');
        return originalStorageSet.call(this,key,value);
      };
    }""")
    save.click()
    assert 'mislukt' in msg.inner_text() and name.input_value() == 'Zev'
    assert 'red → Zea' in card.inner_text()
    page.evaluate('()=>{Storage.prototype.setItem=originalStorageSet}')
    name.press('Enter')
    assert 'red → Zev' in card.inner_text() and 'Zev' in panel.inner_text()
    assert rows() == before
    remove(False)
    assert 'Zev' in panel.inner_text()
    page.reload(wait_until='networkidle')
    open_editor(clip_id)
    assert 'red → Zev' in card.inner_text() and rows() == before
    # Compare-and-check when another tab changes the list during an edit.
    toggle_list()
    panel.locator('[data-edit-name="0"]').click()
    name.fill('Zeva')
    other = page.context.new_page()
    try:
        other.goto('/#home', wait_until='networkidle')
        other.evaluate('k=>localStorage.removeItem(k)', key)
        page.wait_for_function('document.querySelector("#nameReview").hidden')
        assert 'elders' in msg.inner_text() and name.input_value() == 'Zeva'
        assert raw() is None and rows() == before
        save.click()
    finally:
        other.close()
    assert 'red → Zeva' in card.inner_text() and stored()['revision'] == original['revision']
    assert not [r for r in requests if r[0] == 'PATCH' or 'Zea' in str(r) or 'Zev' in str(r)]
    # Only the confirmation of one occurrence edits this draft.
    card.locator('.nameUse').click()
    after = rows()
    assert after[0]['text'] == 'Take the Zeva card.' and all(
        (a['start'], a['end']) == (b['start'], b['end'])
        for a,b in zip(after[0]['words'], before[0]['words']))
    assert page.evaluate('cvEditor.saveDraft()')
    assert stored()['captions'] == after
    assert all('glossary' not in (body or '') and 'userProvided' not in (body or '') for _,_,body in requests)
    page.locator('#undoEdit').click()
    page.wait_for_function("cvEditor.activeDraft().captions[0].words[2].text==='red'")
    assert rows() == before and raw() is not None
    assert page.evaluate('cvEditor.saveDraft()')
    page.evaluate('()=>cvEditor.editDoc(d=>d.locks={...d.locks,captions:true})')
    assert card.is_hidden() and rows() == before
    page.locator('#undoEdit').click()
    card.wait_for()
    card.locator('.nameUse').click()
    assert page.evaluate('cvEditor.saveDraft()') and rows() == after
    toggle_list()
    remove(True)
    assert raw() is None and rows() == after and stored()['captions'] == after
    # Save the pair again. It cannot change a manual cue, even in a later visit.
    name.fill('Zevi')
    heard.fill('red')
    save.click()
    assert card.is_hidden() and rows() == after
    sibling = api.post('/api/sources/' + original['sourceId'] + '/draft', data=dict(start=0,end=5))
    assert sibling.ok
    open_editor(sibling.json()['id'])
    toggle_list()
    assert 'Zevi' in panel.inner_text()
    # Open a different real synthetic source and check both directions.
    data = (base['OUT'] / 'input.mp4').read_bytes()
    source = api.post('/api/sources', multipart={'video': dict(name='Other.mp4', mimeType='video/mp4', buffer=data)})
    assert source.ok and source.json()['id'] != original['sourceId']
    draft = api.post('/api/sources/' + source.json()['id'] + '/draft', data=dict(start=0,end=5))
    assert draft.ok
    open_editor(draft.json()['id'])
    toggle_list()
    assert not panel.locator('li').count() and name.input_value() == '' and heard.input_value() == ''
    open_editor(clip_id)
    toggle_list()
    assert 'Zevi' in panel.inner_text() and rows() == after and card.is_hidden()
    # A malformed local entry must never silently erase or expose the data.
    page.evaluate("""k=>{localStorage.setItem(k,'bad input');cvEditor.paintEditor()}""", key)
    assert 'onleesbaar' in msg.inner_text() and save.is_disabled() and raw() == 'bad input'
    page.once('dialog', lambda d: d.dismiss())
    panel.locator('.nameReset').click()
    assert raw() == 'bad input'
    page.once('dialog', lambda d: d.accept())
    panel.locator('.nameReset').click()
    assert raw() is None and save.is_enabled() and rows() == after
    name.fill('Zevi')
    save.click()
    page.evaluate("""()=>{cvEditor.currentClip().sensitive=true;window.dispatchEvent(new Event('cv-state'))}""")
    assert panel.is_hidden() and not panel.locator('li').count() and card.is_hidden()


if __name__ == '__main__':
    base['run'](exercise,'local names, correction, edit, cancel, storage failure, two tabs, undo, removal and source isolation')
