"""Verify the transition from native plans to observed publications on loopback only."""
import importlib.util
import json
import os
from pathlib import Path

spec = importlib.util.spec_from_file_location('clock_ui', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)

# Give only the two independent test routes access to the synthetic upload folder.
LOCAL_COPIES = """
for(const m of [require('./lib/calendar'),require('./lib/evidence')]){
 const register=m.register;
 m.register=(app,opts)=>{
  if(opts.DATA!==path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN,'api')||opts.desktopRoot)
   throw Error('Expected isolated test data');
  register(app,{...opts,desktopRoot:path.join(opts.DATA,'uploads')});
 };
}
"""

SEED = """
const fs=require('node:fs'),evidence=require('./lib/evidence');
const bytes=fs.readFileSync(file);
const localCopy={relative:path.basename(file),size:bytes.length,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')};
const at='2025-01-03T11:00:00Z',checkedAt='2025-01-03T10:38:00Z',videoId='1234567890123456789';
const rows=[
 {id:'tt',platform:'TikTok',status:'studio',videoId,at,localCopy,name:'Sprint naar de finish',text:'Wie wint?',comments:true,privacy:'public'},
 {id:'ig',platform:'Instagram',status:'studio',at,localCopy,name:'Sprint naar de finish',text:'Wie wint?',partial:true},
 {id:'old',platform:'Instagram',status:'completed',at:'2025-01-03T08:00:00Z',name:'Oude upload'},
 {id:'cancel',platform:'TikTok',status:'cancelled',at:'2025-01-03T09:00:00Z',name:'Afgelaste race'},
 {id:'plan',platform:'TikTok',status:'vidiq',at:'2025-01-03T07:00:00Z',name:'Oude planning'}
];
fs.writeFileSync(path.join(folder,'calendar.json'),JSON.stringify({rows,checkedAt}));
const post=evidence.postInfo({platform:'tiktok',video:videoId,publishedAt:at,withoutExport:true,postTitle:'Sprint naar de finish'});
post.snapshots.push(evidence.snapshot({source:'Test',at:'2025-01-03T12:00:00Z',views:8,likes:1,likePeak:2.5},post));
store.run(post.id,'evidence',JSON.stringify(post));
store.run('calendar:tt','calendarEdit',JSON.stringify({id:'calendar:tt',version:2,source:checkedAt,changes:{action:'cancel'}}));
"""


def exercise(page, _clip):
    scheduler = 'https://business.facebook.com/latest/posts/scheduled_posts'
    published = 'https://business.facebook.com/latest/posts/published_posts'
    source = fx.FOLDER / 'api' / 'calendar.json'
    calendar = page.locator('#calendar')
    dialog = page.locator('#calendarEdit')
    card = lambda key: calendar.locator('.calCard').filter(has=page.locator('[data-cal-row="' + key + '"]'))
    errors = []

    def intercept(route):
        req = route.request
        if req.url == fx.HOST + '/api/publishing/planList':
            return route.fulfill(json={'jobs': [], 'drafts': []})
        if req.url == fx.HOST + '/api/publishing/planAlerts':
            return route.fulfill(json=[])
        if req.method in ('GET', 'HEAD') and req.url.startswith(fx.HOST + '/'):
            return route.continue_()
        errors.append((req.method, req.url))
        return route.abort()

    def screen(name, item, width):
        page.set_viewport_size(dict(width=width, height=890))
        target = fx.FOLDER / f'{name}-{width}.png'
        if item == calendar:
            page.evaluate('window.scrollTo(0,0)')
            page.screenshot(path=target, full_page=True, animations='disabled')
        else:
            item.screenshot(path=target, animations='disabled')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert item.evaluate('n=>n.scrollWidth<=n.clientWidth+1')

    page.route('**/*', intercept)
    page.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    page.goto(fx.HOST + '/#calendar', wait_until='networkidle')
    calendar.locator('[data-past]').click()
    assert 'Publicatie bevestigd' not in calendar.inner_text()
    assert card('ig').locator('a').get_attribute('href') == scheduler
    data = json.loads(source.read_text())
    for r in data['rows'][:2]:
        r.update(status='completed', publicationVerified=True, verifiedAt='2025-01-03T11:12:00Z', plannedAt=r['at'])
    data['rows'][1].update(postId='12345678901234567', at='2025-01-03T11:01:00Z')
    source.write_text(json.dumps(data))
    expected = source.read_bytes()
    calendar.locator('[data-read]').click()
    card('ig').get_by_text('Publicatie bevestigd', exact=True).wait_for()
    assert calendar.inner_text().count('Publicatie bevestigd') == 2
    assert calendar.locator('[data-copy]').inner_text() == 'Kopieer vraag om update'
    assert card('ig').locator('a').get_attribute('href') == published
    assert '1 min later dan gepland' in card('ig').inner_text()
    assert '12:01' in card('ig').inner_text() and '12:00' in card('tt').inner_text()
    assert 'dan gepland' not in card('tt').inner_text()
    assert 'Afgerond' in card('old').inner_text() and 'Geannuleerd' in card('cancel').inner_text()
    for width in (390, 1280):
        screen('calendar', calendar, width)
        for key in ('ig', 'tt'):
            card(key).locator('[data-cal-row]').click()
            assert 'Publicatie bevestigd' in dialog.inner_text()
            assert not dialog.locator('[name=action],[name=local],[name=comments],[name=privacy],button.primary,[data-reset]').count()
            assert dialog.locator('textarea').evaluate('t=>t.readOnly')
            if key == 'ig':
                assert dialog.locator('a').get_attribute('href') == published
                assert '12:00 · 1 min later' in dialog.inner_text()
                assert dialog.locator('dd').all_text_contents()[:2] == ['Niet vastgelegd', 'Niet vastgelegd']
            else:
                assert dialog.locator('dd').all_text_contents()[:2] == ['Openbaar', 'Toegestaan']
            page.wait_for_function('document.querySelector("#calendarEdit video")?.readyState>=1')
            video = dialog.locator('video')
            assert video.get_attribute('src').startswith('/api/calendar/' + key + '/preview?proof=')
            assert video.evaluate('v=>v.duration') == 7
            video.evaluate('v=>{v.currentTime=1}')
            page.wait_for_function('()=>{const v=document.querySelector("#calendarEdit video");return !v.seeking && v.currentTime===1 && v.readyState>=2}')
            screen(key, dialog, width)
            dialog.locator('[data-close]').click()
    page.goto(fx.HOST + '/#insights', wait_until='networkidle')
    page.locator('#evPlatforms [value=tiktok]').click()
    page.locator('#evidence button', has_text='Meeste likes').first.click()
    page.wait_for_function('document.querySelector("dialog.evDialog video")?.currentTime===2.5')
    assert page.locator('dialog.evDialog video').get_attribute('src').startswith('/api/calendar/tt/preview?proof=')
    assert source.read_bytes() == expected
    assert not errors, errors
    print('Calendar checks passed, including confirmed status, local previews and the TikTok measurement.')


if __name__ == '__main__':
    os.environ.update(CLIPVERSE_CPU_ONLY='1', CLIPVERSE_OFFLINE='1')
    fx = clock.fixture_module()
    for marker, setup in [("const {db,app}=require('./server');", LOCAL_COPIES), ("store.run(id,'clip',JSON.stringify(clip));", SEED)]:
        assert fx.FIXTURE.count(marker) == 1
        fx.FIXTURE = fx.FIXTURE.replace(marker, setup + marker)
    fx.run_browser = lambda clip: clock.run_browser(fx, clip, exercise)
    fx.main()
