"""Use the isolated studio fixture to export, recut, export again, play and replace."""
from pathlib import Path
import runpy
from time import monotonic, sleep

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, _words):
    root = base['OUT'] / 'api' / 'exports'
    route = '/api/clips/' + clip_id
    files = '/api/delivery/' + clip_id
    origin = api.get('/api/state').url.split('/api/')[0]
    headers = {'Origin': origin}

    def state():
        return api.get('/api/state', headers={'X-CV-Layout': 'compact'}).json()

    def render():
        edited = state()['clips'][0]
        result = api.post(route + '/export', data={'revision': edited['revision']})
        assert result.status == 202, result.text()
        job_id = result.json()['id']
        until = monotonic() + 40
        while monotonic() < until:
            data = state()
            job = next(item for item in data['jobs'] if item['id'] == job_id)
            if job['status'] == 'done':
                video = data['clips'][0]['export']
                assert job['output'] == {key: video[key] for key in ('artifact','revision')}
                assert video['delivery']['clipId'] == clip_id
                assert video['revision'] == edited['revision']
                return job, video
            assert job['status'] in ['running', 'queued'], job.get('error')
            sleep(.12)
        raise AssertionError('export timeout')

    def save(start, end):
        clip = state()['clips'][0]
        options = dict(revision=clip['revision'], start=start, end=end,
                       segments=[dict(start=start, end=end)], layout='blur',
                       captions=clip['captions'], outputSize=720, outputRatio='9:16')
        saved = api.patch(route, data=options)
        assert saved.ok, saved.text()

    save(0, 2.4)
    previous, first = render()
    before = (root / first['file']).read_bytes()
    save(1, 5)
    current, second = render()
    assert first['artifact'] != second['artifact']
    assert before != (root / second['file']).read_bytes()
    history = files + '/history/' + previous['id']
    assert api.get(history).status == 403
    assert api.get(history, headers=headers).body() == before
    part = api.get(history, headers={**headers, 'Range': 'bytes=8-47'})
    assert part.status == 206 and part.body() == before[8:48]
    assert api.get(files+'/history/'+current['id'], headers=headers).status == 404
    assert api.post(files+'/status', headers=headers, data=previous['output']).status == 409
    assert api.get(route+'/video?v='+str(first['revision'])+'&artifact='+first['artifact']).status == 409

    page.goto('/#queue', wait_until='networkidle')
    earlier = page.locator('[data-task="'+previous['id']+'"]')
    latest = page.locator('[data-task="'+current['id']+'"]')
    assert 'Eerdere versie' in earlier.inner_text() and 'MP4 beschikbaar' in latest.inner_text()
    assert not earlier.locator('[data-reveal]').count()
    for width in [1280, 390, 320]:
        page.set_viewport_size(dict(width=width, height=840))
        earlier.locator('[data-past-export]').click()
        page.wait_for_function('document.querySelector("#cvDelivery video")?.readyState >= 2')
        player = page.locator('#cvDelivery video')
        assert history in player.get_attribute('src')
        assert abs(player.evaluate('v=>v.duration') - 2.4) < .15
        assert page.evaluate('document.documentElement.scrollWidth') <= width
        dialog = page.locator('#cvDelivery')
        assert dialog.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        dialog.screenshot(path=str(base['OUT']/f'previous-{width}.png'))
        dialog.get_by_role('button', name='Sluiten').click()
    latest.locator('[data-play-delivery]').click()
    page.wait_for_function('document.querySelector("#cvDelivery video")?.readyState>=2')
    assert second['artifact'] in player.get_attribute('src')
    assert abs(player.evaluate('v=>v.duration') - 4) < .15
    page.locator('#cvDelivery').get_by_role('button', name='Sluiten').click()

    replacement, third = render()
    assert third['revision'] == second['revision'] and third['artifact'] != second['artifact']
    assert api.post(files+'/status', headers=headers, data=current['output']).status == 409
    assert api.post(files+'/status', headers=headers, data=replacement['output']).ok
    assert api.get(route+'/video?v='+str(second['revision'])+'&artifact='+second['artifact']).status == 409
    page.reload(wait_until='networkidle')
    assert 'vervangen' in latest.inner_text()
    assert not latest.locator('[data-past-export]').count()
    assert not latest.locator('[data-reveal]').count()
    # Even with an identical byte count and a cached seek, stale content must fail.
    (root / first['file']).write_bytes(before[:-1] + bytes([before[-1]^1]))
    assert api.get(history, headers=headers).status == 404


if __name__ == '__main__':
    base['run'](exercise,'two cuts, same-revision replacement, byte ranges, stale controls and tamper detection')
