"""One local export. Three independent disclosure choices. No external traffic."""
from pathlib import Path
import runpy
from time import monotonic, sleep

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, words):
    root = base['OUT'] / 'api' / 'exports'
    route = '/api/clips/' + clip_id

    def state():
        return api.get('/api/state', headers={'X-CV-Layout': 'compact'}).json()

    clip = state()['clips'][0]
    saved = api.patch(route, data=dict(
        revision=clip['revision'], start=0, end=2.4, segments=[dict(start=0, end=2.4)],
        outputRatio='9:16', outputSize=720, captions=clip['captions'][:1], layout='blur'))
    assert saved.ok, saved.text()
    out = api.post(route + '/export', data={'revision': state()['clips'][0]['revision']})
    assert out.status == 202, out.text()
    until = monotonic() + 50
    while monotonic() < until:
        data = state()
        job = next(item for item in data['jobs'] if item['id'] == out.json()['id'])
        if job['status'] == 'done':
            rendered = root / data['clips'][0]['export']['file']
            break
        assert job['status'] in ['running', 'queued'], job.get('error')
        sleep(.1)
    else:
        raise AssertionError('export timeout')

    page.goto('/#home', wait_until='networkidle')
    modal = page.locator('dialog.cv-preflight')
    panels = modal.locator('.pf-review > div:last-child > div:visible')
    select = lambda label: modal.get_by_role('button', name=label, exact=True).click()
    close = lambda: select('Sluiten')

    def review():
        page.evaluate('id=>window.cvPreflight.open(id)', clip_id)
        modal.locator('video').wait_for()
        page.wait_for_function("document.querySelector('.cv-preflight video').readyState >= 1")

    def fields():
        d = panels.locator('details').filter(has=page.locator('.pf-declaration'))
        d.locator('summary').click()
        return d

    def values(d):
        return d.locator('.pf-declaration select').evaluate_all('es=>es.map(e=>e.value)')

    review()
    video = modal.locator('video').get_attribute('src')
    assert api.get(video, headers={'Range': 'bytes=0-63'}).body() == rendered.read_bytes()[:64]
    names = ['TikTok', 'YouTube Shorts', 'Instagram Reels']
    for i, size in enumerate([1250, 390, 320]):
        page.set_viewport_size(dict(width=size, height=800))
        select(names[i])
        d = fields()
        assert values(d) == ['unknown'] * 3
        assert modal.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
        assert d.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
        d.get_by_label('Beoordeling').select_option('checked')
        select('Controle lokaal opslaan')
        assert d.locator('.pf-declaration select').first.evaluate('el=>el===document.activeElement')
        for idx, value in enumerate(['yes', 'no', 'no' if not i else 'yes']):
            d.locator('.pf-declaration select').nth(idx).select_option(value)
        select('Controle lokaal opslaan')
        panels.get_by_text('Opgeslagen voor '+names[i], exact=False).wait_for()
    close()
    review()
    for i in [2,0,1]:
        select(names[i])
        assert values(fields()) == ['yes', 'no', 'no' if not i else 'yes']
    close()
    data = rendered.read_bytes()
    rendered.write_bytes(data[:-1] + bytes([data[-1]^1]))
    assert api.get(video,headers={'Range':'bytes=0-63'}).status == 409
    assert api.get(route+'/video').ok


if __name__ == '__main__':
    base['run'](exercise,'two audio types, three independent local reviews, playback tied to rendered file')
