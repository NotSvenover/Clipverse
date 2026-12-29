"""One local TikTok evidence workflow, independent of social connections and exports."""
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
    page.locator('#evPlatforms [value=tiktok]').click()
    scope = page.locator('#evidence')
    form = page.locator('dialog.evDialog form')
    field = lambda name: form.locator('[name=' + name + ']')
    for num, (at, views, likes, own) in enumerate([
        ('18:30', '100', '6', ''), ('18:31', '85', '8', '1'), ('19:00', '112', '10', '')
    ]):
        page.set_viewport_size(dict(width=[1440,390,320][num], height=815))
        if num < 2:
            scope.get_by_role('button', name='Publicatie koppelen', exact=True).click()
            assert field('clipId').input_value() == ''
            field('video').fill('https://www.tiktok.com/@demo/video/730000000000000000' + str(num))
            field('postTitle').fill('Testvideo ' + str(num))
            field('publishedAt').fill('2025-01-02T18:00')
        else:
            scope.get_by_role('button', name='Meting toevoegen', exact=True).click()
        field('at').fill('2025-01-02T'+at)
        field('source').fill('Testmeting')
        field('visibility').select_option('public')
        field('eligibility').select_option('noNotice')
        field('views').fill(views)
        if num == 2:
            form.locator('summary', has_text='Retentie en verkeersbron').click()
            field('points').fill('0 100\n1 85\n3 65\n4 61\n6 50')
        if num == 1:
            field('watch').fill('8.7')
            field('forYou').fill('78')
        form.locator('summary', has_text='Interacties en correcties').click()
        field('likes').fill(likes)
        if num < 2:
            field('followers').fill(str(1-num))
            field('omit_followers').fill('0')
        if own:
            field('omit_likes').fill(own)
        assert form.evaluate('(x)=>x.scrollWidth<=x.clientWidth+1')
        form.get_by_text('Lokaal bewaren').click()
        page.locator('dialog.evDialog').wait_for(state='detached')
        scope.locator('.evHero h2', has_text='Testvideo ' + str(min(1,num))).wait_for()
    hero = scope.locator('.evHero')
    hero.get_by_text('27 weergaven erbij',exact=False).wait_for()
    assert '8,93 likes per 100 views' in hero.inner_text()
    assert '8,7 s' not in hero.inner_text()
    hero.get_by_role('button',name='Eerdere kijktijd bekijken').click()
    opened = page.locator('dialog.evDialog details[open]')
    assert opened.count() == 1 and '85 views' in opened.locator('summary').inner_text()
    assert '8,7' in opened.inner_text()
    assert opened.locator('summary').evaluate('n=>n===document.activeElement')
    page.keyboard.press('Escape')
    hero.get_by_role('button',name='Likes per seconde toevoegen').click()
    field('points').fill('1 32\n1 32')
    form.get_by_text('Lokaal bewaren').click()
    form.get_by_text('Gebruik elke seconde één keer.').wait_for()
    field('points').fill('0 8\n1 32\n2 18\n4 12,5\n6 0')
    form.get_by_text('Lokaal bewaren').click()
    page.locator('dialog.evDialog').wait_for(state='detached')
    timing = hero.locator('.evTiming')
    timing.get_by_text('Rond 58%',exact=False).wait_for()
    assert '8,7 s' not in hero.inner_text()
    assert '32% van alle likes' in timing.inner_text()
    assert '85% kijkt nog' in timing.inner_text()
    assert timing.get_by_role('button',name='Moment bekijken').count() == 0
    slider=timing.get_by_role('slider')
    slider.press('ArrowRight')
    assert '18% van alle likes' in timing.inner_text() and '— kijkt nog' in timing.inner_text()
    slider.press('ArrowRight')
    assert '— van alle likes' in timing.inner_text() and '65% kijkt nog' in timing.inner_text()
    slider.press('End')
    assert '0% van alle likes' in timing.inner_text()
    slider.press('ArrowLeft')
    assert '12,5% van alle likes' in timing.inner_text()
    for width in [320,390,1440]:
        page.set_viewport_size(dict(width=width,height=864))
        plot=timing.locator('.evLikePlot')
        plot.click(position={'x':plot.bounding_box()['width']/6,'y':31})
        assert '32% van alle likes' in timing.inner_text()
        assert '1 s' in slider.get_attribute('aria-valuetext')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert timing.evaluate('(n)=>n.scrollWidth<=n.clientWidth+1')
        timing.screenshot(path=str(OUT / ('like-moments-'+str(width)+'.png')))
    timing.locator('summary').click()
    timing.get_by_role('button',name='Verdeling corrigeren').click()
    assert '4 12.5' in field('points').input_value()
    field('points').fill('0 8\n1 32\n2 18\n4 12\n6 0')
    form.get_by_text('Lokaal bewaren').click()
    page.locator('dialog.evDialog').wait_for(state='detached')
    timing.locator('p',has_text='versie 2').wait_for(state='attached')
    assert 'versie 1' in timing.text_content()
    assert 'versie 2' in timing.text_content()
    page.reload(wait_until='networkidle')
    page.locator('#evPlatforms [value=tiktok]').click()
    scope.get_by_role('button', name='Vergelijken', exact=True).click()
    section = scope.locator('.evReach')
    assert section.locator('select').input_value() == '0.5'
    assert section.locator('.evStats').first.locator('strong').all_text_contents() == ['92,5', '0', '1 van 2']
    assert section.locator('.evStats').nth(1).locator('strong').all_text_contents() == ['1','5,41','5,41']
    assert '185 views · 2 van 2' in section.inner_text()
    section.locator('summary',has_text='Cijfers per TikTok').click()
    cards=section.locator('article')
    assert cards.count() == 2
    assert cards.nth(0).locator('strong').all_text_contents()==['85','8','9,41','8,24']
    assert cards.nth(1).locator('strong').all_text_contents()==['100','6','6','—']
    assert '31 min' in cards.nth(0).inner_text()
    for width in [320,390,1440]:
        page.set_viewport_size(dict(width=width,height=864))
        section.scroll_into_view_if_needed()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert scope.evaluate('(n)=>n.scrollWidth<=n.clientWidth+1')
        assert cards.evaluate_all('ns=>ns.every(n=>n.scrollWidth<=n.clientWidth+1)')
        selector = section.locator('select')
        selector.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
        selector.click(trial=True, timeout=3000)
        cards.nth(0).evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
        page.screenshot(path=str(OUT / ('tt-reach-'+str(width)+'.png')))
    section.locator('select').select_option('1')
    assert 'Nog geen volgerscijfers' in section.inner_text()
    assert cards.count() == 1
    assert cards.locator('strong').all_text_contents()==['112','10','8,93','—']
    assert '8,7 s' not in cards.text_content()
    section.locator('select').select_option('48')
    assert 'zonder meting' in section.inner_text()
    assert section.locator('.evStats').count()==0
    data=api.get('/api/evidence').json()
    assert len(data['posts']) == 2 and not data['cohorts']
    assert writes.count('evidence/snapshot') == 3, writes
    assert writes.count('evidence/like-timing') == 2, writes
    assert set(writes) <= {'evidence/snapshot','evidence/like-timing','publishing/planAlerts'}, writes


if __name__ == '__main__':
    helpers['run'](reach_check, 'TikTok like rates, earlier watch time, elapsed time and age matching, 3 widths')
    print(OUT)
    # Read the same isolated database in a genuinely fresh process. The
    # browser reload alone would not detect a memory-only implementation.
    restart = """
    const assert=require('node:assert/strict');
    if(!/^caption-ui-[0-9a-f]{12}$/.test(process.env.CLIPVERSE_TEST_RUN))throw Error('Missing fixture');
    const {app,db}=require('./server');
    const svr=app.listen(0,'127.0.0.1',async()=>{
      try{
        const r=await fetch('http://127.0.0.1:'+svr.address().port+'/api/evidence');
        const data=await r.json(), half=data.tiktokReach.reports.find(x=>x.h===0.5);
        assert.equal(half.reported,2);
        assert.equal(half.views,92.5);
        assert.equal(half.readings[0].likes,8);
        assert.equal(half.readings[1].correctedPer100,null);
        const p=data.posts.find(x=>x.title==='Testvideo 1');
        assert.equal(p.likeTimings.length,2);
        assert.equal(p.likeTimings[1].at,p.snapshots.at(-1).at);
        assert.equal(p.likeTimings[1].points[3].percent,12);
        assert.equal(p.likeTimings[0].points[3].percent,12.5);
        assert.equal(data.shortsReach.total,0);
        console.log('PASS after server restart');
      }finally{svr.closeAllConnections();svr.close(()=>db.close())}
    });
    """
    result = subprocess.run(['node', '-e', restart], cwd=helpers['ROOT'], timeout=25,
                            capture_output=True, text=True, creationflags=helpers['FLAGS'],
                            env=dict(os.environ, CLIPVERSE_TEST_RUN=helpers['RUN'], CLIPVERSE_CPU_ONLY='1'))
    assert result.returncode == 0 and 'PASS after server restart' in result.stdout, (result.stderr, result.stdout)
    print(result.stdout.strip())
