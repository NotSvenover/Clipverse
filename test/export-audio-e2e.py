"""Local delivered MP4, native player, silent and timed AAC. No public traffic."""
from pathlib import Path
from time import monotonic, sleep
import runpy
import subprocess

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))


def exercise(page, api, clip_id, _):
    def export(key):
        clips = api.get('/api/state').json()['clips']
        current = next(c for c in clips if c['id'] == key)
        out = api.post('/api/clips/' + key + '/export', data={'revision': current['revision']})
        assert out.status == 202, out.text()
        until = monotonic() + 55
        while monotonic() < until:
            item = next(j for j in api.get('/api/state').json()['jobs'] if j['id'] == out.json()['id'])
            if item['status'] == 'done':
                break
            assert item['status'] in ['queued', 'running'], item.get('error')
            sleep(.12)
        else:
            raise AssertionError('export timeout')
        page.goto('/#home', wait_until='networkidle')
        page.evaluate('id => window.cvPreflight.open(id)', key)
        modal.locator('video').wait_for()
        page.wait_for_function("document.querySelector('.cv-preflight video').readyState >= 1")
        assert video.evaluate('v=>v.paused')
        section.locator('summary').click()
        return api.get('/api/preflight/' + key).json()

    modal = page.locator('dialog.cv-preflight')
    section = modal.locator('.pf-sound')
    video = modal.locator('video')
    close = modal.get_by_role('button', name='Sluiten', exact=True)
    silent = export(clip_id)
    assert silent['sound']['silent'] and 'spoor is stil' in section.inner_text()
    assert not section.locator('button').count()
    close.click()
    modal.wait_for(state='detached')

    source = base['OUT'] / 'quiet.mp4'
    subprocess.run([str(base['ROOT'] / 'data/tools/ffmpeg.exe'), '-loglevel', 'error',
                    '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=12:d=10',
                    '-f', 'lavfi', '-i', "sine=f=430:r=48000:d=10,volume=enable='between(t,3,5)':volume=0",
                    '-c:a', 'aac', '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast', str(source)],
                   check=True, creationflags=base['FLAGS'], timeout=15)
    uploaded = api.post('/api/sources', multipart={
        'video': dict(name='Quiet.mp4', mimeType='video/mp4', buffer=source.read_bytes())
    })
    assert uploaded.ok, uploaded.text()
    draft = api.post('/api/sources/' + uploaded.json()['id'] + '/draft', data=dict(start=0, end=9))
    assert draft.ok, draft.text()
    key = draft.json()['id']
    report = export(key)
    sound = report['sound']
    assert len(sound['quiet']) == 1 and not sound['tailUnconfirmed'], sound
    assert 'dBTP' in section.inner_text() and 'LUFS' in section.inner_text()
    video.evaluate('v=>{v.volume=.29;v.muted=true}')
    for width in (1310, 758, 390, 320):
        page.set_viewport_size(dict(width=width, height=800))
        assert modal.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
        assert section.evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
        assert section.locator('button').count() == 3
        for index, expected in [(1, report['info']['duration']-4), (0, 0), (2, sound['quiet'][0]['start']-1)]:
            jump = section.locator('button').nth(index)
            assert jump.bounding_box()['height'] >= 44
            jump.click()
            page.wait_for_function("() => {const v=document.querySelector('.cv-preflight video'); return !v.paused&&!v.seeking}")
            current = video.evaluate('v=>{v.pause(); return [v.currentTime,v.muted,v.volume]}')
            assert abs(current[0]-expected) < .55 and current[1:] == [True, .29], current
        section.scroll_into_view_if_needed()
        section.screenshot(path=str(base['OUT'] / f'listen-{width}.png'))
    video.evaluate('v=>v.muted=false')
    section.locator('[role=status]').wait_for(state='hidden')
    section.locator('button').first.click()
    close.click()
    modal.wait_for(state='detached')
    after = api.get('/api/preflight/' + key).json()
    assert report['sound'] == after['sound'] and report['hash'] == after['hash']
    assert all(not r['current'] for r in after['reports'].values())


if __name__ == '__main__':
    base['run'](exercise, 'silent / quiet / tail, 12 seeks, volume retained, no auto approval')
