"""An isolated studio, synthetic Twitch recovery clock and no provider calls."""
from pathlib import Path
import runpy

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, _words):
    calls = []
    missed = dict(id='one-gap', monitorId='monitor-1', channel='example',
                  start=1798166400000, end=1798166497000, reason='connection', evidence='source',
                  archiveStatus='open')
    rows = [missed, dict(missed, id='queued', channel='second', archiveStatus='queued'),
            dict(missed, id='done', channel='third', archiveStatus='complete'),
            dict(missed, id='failed', channel='fourth', archiveStatus='failed'),
            dict(missed, id='partial', channel='fifth', archiveStatus='partial')]
    result = dict(name='Example', title='Old stream', vod='9827', liveGap=missed['id'],
                  mode='gaps', date='2026-12-25T01:00:00Z', duration=1800,
                  range=dict(start=334, end=491), estimate=dict(windows=1, transferMB=111, storageMB=111))

    def preview(route):
        assert route.request.post_data_json == {'liveGap': missed['id']}
        calls.append('preview')
        route.fulfill(json=[result])

    def confirm(route):
        args = route.request.post_data_json
        assert [args[k] for k in ('source', 'mode', 'from', 'to', 'liveGap')] == ['9827', 'gaps', '334', '491', 'one-gap']
        calls.append('confirm')
        route.fulfill(status=202, json={'started': True})

    page.route('**/api/radar/missed', lambda r: r.fulfill(json=rows))
    page.route('**/api/radar/preview', preview)
    page.route('**/api/radar', confirm)
    page.goto('/#batch', wait_until='networkidle')
    title = page.locator('#archiveMissedTitle')
    title.focus()
    page.keyboard.press('Enter')
    page.keyboard.press('Tab')
    assert page.evaluate('document.activeElement.dataset.missed') == 'one-gap'
    assert '1 van 5 nagekeken' in title.inner_text()
    assert page.locator('[data-missed]').count() == 3
    assert page.locator('[data-gap="queued"] button, [data-gap="done"] button').count() == 0
    btn = page.locator('[data-missed="one-gap"]')
    for width in [1440,390,320]:
        page.set_viewport_size(dict(width=width, height=880))
        btn.scroll_into_view_if_needed()
        assert btn.bounding_box()['width'] > 80
        assert btn.bounding_box()['height'] >= 44
        assert page.locator('#archiveMissedRows').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        page.locator('#archiveMissed').screenshot(path=str(base['OUT']/f'missed-{width}.png'))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')

    def refresh(phase, text):
        missed['archiveStatus'] = phase
        page.evaluate("state.radar.stopped=!state.radar.stopped; window.dispatchEvent(new Event('cv-state'))")
        page.locator('[data-gap="one-gap"]').get_by_text(text).wait_for()

    refresh('partial', 'Archief deels nagekeken')
    assert page.evaluate('document.activeElement.dataset.missed') == 'one-gap'
    refresh('complete', 'Archief volledig nagekeken')
    assert page.evaluate('document.activeElement.dataset.gap') == 'one-gap'
    assert btn.count() == 0
    refresh('stale', 'Archiefbestand gewijzigd of weg')
    assert page.evaluate('document.activeElement.dataset.missed') == 'one-gap'
    refresh('interrupted', 'Archiefcontrole onderbroken')
    assert page.evaluate('document.activeElement.dataset.missed') == 'one-gap'
    assert not calls
    page.keyboard.press('Enter')
    go = page.locator('#radarGo')
    go.wait_for(state='visible')
    assert go.inner_text() == 'Analyseer dit stuk'
    assert page.locator('#archiveSource').input_value() == '9827'
    assert 'geschat' in page.locator('#radarStatus').text_content()
    assert calls == ['preview']
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    go.press('Enter')
    page.wait_for_function("document.getElementById('radarStatus').textContent.includes('lokaal')")
    assert calls == ['preview','confirm']


if __name__ == '__main__':
    base['run'](exercise, 'archive recovery requires deliberate start for a previewed time range')
