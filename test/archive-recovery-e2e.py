"""An isolated studio, synthetic Twitch recovery clock and no provider calls."""
from pathlib import Path
import runpy

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, _words):
    calls = []
    missed = dict(id='one-gap', monitorId='monitor-1', channel='example',
                  start=1798166400000, end=1798166500000, reason='connection')
    result = dict(name='Example', title='Old stream', vod='9827', liveGap=missed['id'],
                  mode='gaps', date='2026-12-25T01:00:00Z', duration=1800,
                  range=dict(start=334, end=476), estimate=dict(windows=1, transferMB=111, storageMB=111))

    def preview(route):
        assert route.request.post_data_json == {'liveGap': missed['id']}
        calls.append('preview')
        route.fulfill(json=[result])

    def confirm(route):
        args = route.request.post_data_json
        assert [args[k] for k in ('source', 'mode', 'from', 'to', 'liveGap')] == ['9827', 'gaps', '334', '476', 'one-gap']
        calls.append('confirm')
        route.fulfill(status=202, json={'started': True})

    page.route('**/api/radar/missed', lambda r: r.fulfill(json=[missed]))
    page.route('**/api/radar/preview', preview)
    page.route('**/api/radar', confirm)
    page.goto('/#batch', wait_until='networkidle')
    page.locator('#archiveMissedTitle').click()
    for width in [1440,390,320]:
        page.set_viewport_size(dict(width=width, height=880))
        btn = page.locator('[data-missed]')
        btn.scroll_into_view_if_needed()
        assert btn.bounding_box()['width'] > 80
        page.locator('#archiveMissed').screenshot(path=str(base['OUT']/f'missed-{width}.png'))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    assert not calls
    page.locator('[data-missed]').click()
    go = page.locator('#radarGo')
    go.wait_for(state='visible')
    assert go.inner_text() == 'Analyseer dit stuk'
    assert page.locator('#archiveSource').input_value() == '9827'
    assert 'geschat' in page.locator('#radarStatus').text_content()
    assert calls == ['preview']
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    go.click()
    page.wait_for_function("document.getElementById('radarStatus').textContent.includes('lokaal')")
    assert calls == ['preview','confirm']


if __name__ == '__main__':
    base['run'](exercise, 'archive recovery requires deliberate start for a previewed time range')
