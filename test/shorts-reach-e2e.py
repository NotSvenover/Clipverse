"""One local YouTube evidence workflow, independent of social connections and exports."""
from pathlib import Path
import os
import runpy
import subprocess

helpers = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))
OUT = helpers['OUT']


def reach_check(page, api, _clip_id, _words):
    writes = []
    page.on('request', lambda r: writes.append(r.url.split('/api/')[-1])
            if r.method == 'POST' and '/api/' in r.url else None)
    page.goto('/#insights', wait_until='networkidle')
    page.locator('#evPlatforms [value=youtube]').click()
    scope = page.locator('#evidence')
    form = page.locator('dialog.evDialog form')
    for num in range(2):
        page.set_viewport_size(dict(width=390 if num else 1440, height=800))
        scope.get_by_role('button', name='Publicatie koppelen', exact=True).click()
        field = lambda name: form.locator('[name=' + name + ']')
        assert field('clipId').input_value() == ''
        field('video').fill('https://www.youtube.com/shorts/abcdefghij' + str(num) + '?si=test')
        field('postTitle').fill('Testvideo ' + str(num))
        field('publishedAt').fill('2025-01-02T18:00')
        field('at').fill('2025-01-03T18:00')
        field('source').fill('Studio')
        field('visibility').select_option('public')
        field('recognition').select_option('short')
        field('views').fill('0' if num else '950')
        if not num:
            field('feedShare').fill('96.7')
        assert form.evaluate('(x)=>x.scrollWidth<=x.clientWidth+1')
        form.get_by_text('Lokaal bewaren').click()
        scope.locator('.evHero h2', has_text='Testvideo ' + str(num)).wait_for()
        assert 'onbekend' in scope.locator('.evNext').inner_text()
        assert 'vundefined' not in scope.inner_text()
        assert 'Zonder export' in scope.inner_text()
    page.reload(wait_until='networkidle')
    page.locator('#evPlatforms [value=youtube]').click()
    scope.get_by_role('button', name='Vergelijken', exact=True).click()
    section = scope.locator('.evReach')
    assert section.locator('.evStats strong').all_text_contents() == ['0 Shorts', '0 Shorts', '2 Shorts']
    assert 'Verkeer uit de feed bij 1 Short.' in section.inner_text()
    for width in [320, 390, 1440]:
        page.set_viewport_size(dict(width=width, height=860))
        section.scroll_into_view_if_needed()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert scope.evaluate('(n)=>n.scrollWidth<=n.clientWidth+1')
        section.screenshot(path=str(OUT / ('reach-' + str(width) + '.png')))
    section.locator('select').select_option('48')
    assert 'zonder meting' in section.inner_text()
    assert section.locator('.evStats').count() == 0
    data = api.get('/api/evidence').json()
    assert len(data['posts']) == 2 and not data['cohorts']
    assert all(p['snapshots'][0]['shown'] is None for p in data['posts'])
    assert writes.count('evidence/snapshot') == 2, writes
    # Legacy planAlerts is a read-only list fetched via POST at each page load.
    assert set(writes) <= {'evidence/snapshot', 'publishing/planAlerts'}, writes


if __name__ == '__main__':
    helpers['run'](reach_check, 'YouTube exposure, traffic percentage, unlinked post history, 3 widths')
    # Read the same isolated database in a genuinely fresh process. The
    # browser reload alone would not detect a memory-only implementation.
    restart = """
    const assert=require('node:assert/strict');
    if(!/^caption-ui-[0-9a-f]{12}$/.test(process.env.CLIPVERSE_TEST_RUN))throw Error('Missing fixture');
    const {app,db}=require('./server');
    const svr=app.listen(0,'127.0.0.1',async()=>{
      try{
        const r=await fetch('http://127.0.0.1:'+svr.address().port+'/api/evidence');
        const data=await r.json(), day=data.shortsReach.reports.find(x=>x.h===24);
        assert.equal(day.unknown,2);
        assert.equal(day.traffic,1);
        assert.equal(day.zeroViews,1);
        assert.equal(day.zero,0);
        assert.ok(data.posts.every(p=>p.withoutExport&&p.snapshots[0].shown===null));
        console.log('PASS after server restart');
      }finally{svr.closeAllConnections();svr.close(()=>db.close())}
    });
    """
    result = subprocess.run(['node', '-e', restart], cwd=helpers['ROOT'], timeout=25,
                            capture_output=True, text=True, creationflags=helpers['FLAGS'],
                            env=dict(os.environ, CLIPVERSE_TEST_RUN=helpers['RUN'], CLIPVERSE_CPU_ONLY='1'))
    assert result.returncode == 0 and 'PASS after server restart' in result.stdout, (result.stderr, result.stdout)
    print(result.stdout.strip())
