"""Exercise Live against intercepted browser requests, without launching a server."""
import argparse
from collections import Counter
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
HOST = 'http://127.0.0.1:51871'
NOW = datetime(2026, 12, 27, 9, tzinfo=timezone.utc)
LIVE = '/api/live-five'
STATE = '/api/state'
REVIEW = '/api/live-review'
DRAFT = 'studio_next, still_typing'


def walk(browser, width):
    context = browser.new_context(viewport={'width': width, 'height': 850}, service_workers='block')
    page = context.new_page()
    page.set_default_timeout(4500)
    page.clock.install(time=NOW)
    page.clock.pause_at(NOW + timedelta(seconds=1))
    failures, writes, issues, pending_write = [], [], [], []
    counts = Counter()
    held = {}
    offline = False
    empty = malformed = False
    phase = 0
    now = int(NOW.timestamp() * 1000) + 1000
    page.on('pageerror', lambda error: failures.append(str(error)))
    page.add_init_script("""(() => {
      const original=window.fetch;
      window.fixture={pending:0,failed:[]};
      window.fetch=async(...args)=>{
        fixture.pending++;
        try{return await original(...args)}
        catch(e){fixture.failed.push([String(args[0]).split('?')[0],e.message]);throw e}
        finally{fixture.pending--}
      }
    })()""")

    def check(value, detail):
        if not value:
            issues.append(detail)

    def reply(route, resumed=False):
        request = route.request
        path = urlsplit(request.url).path
        if not request.url.startswith(HOST + '/'):
            failures.append('blocked external request')
            return route.abort()
        if not path.startswith('/api/'):
            if path == '/title-reference.js':
                return route.fulfill(content_type='application/javascript', body='globalThis.clipverseTitleArt={}')
            folder = ROOT / ('lib' if path in ('/studio-captions.js', '/story-title.js') else 'public')
            name = 'short-captions.js' if path == '/studio-captions.js' else path.lstrip('/') or 'index.html'
            file = (folder / name).resolve()
            if not file.is_relative_to(folder) or not file.is_file():
                return route.fulfill(status=404, body='')
            return route.fulfill(path=file)
        if path == '/api/publishing/planAlerts':
            return route.fulfill(json=[])
        if request.method != 'GET':
            writes.append((path, request.method))
            if request.method == 'POST' and path == LIVE:
                pending_write.append(route)
                return
            return route.abort('connectionrefused')
        if not resumed:
            counts[path] += 1
        if offline:
            return route.abort('connectionrefused')
        if path in held:
            held[path].append(route)
            return
        if path == STATE:
            monitor = dict(id='one', platform='Twitch', active=True, status='live', captureId='session',
                           lastSegmentAt=now - 1000, capturedSeconds=80 + phase * 10, analyzedSeconds=70,
                           options={'fastLive': True}, meta={'title': 'Station one'}, detail='Stream opnemen.')
            return route.fulfill(json=dict(jobs=[], clips=[], sources=[], monitors=[] if empty else [monitor], downloads=[],
                                           hardware=dict(threads=1, ramGB=4), capabilities=dict(urls=True)))
        if path == LIVE:
            if malformed:
                return route.fulfill(json=dict(names=['studio_one'], channels=[], recording=0, limit=3,
                                               run='known', until=8640000000000000))
            if empty:
                return route.fulfill(json=dict(names=[], channels=[], recording=0, limit=3, run=None, until=0))
            return route.fulfill(json=dict(names=['studio_one', 'studio_two'], recording=1, run='known',
                limit=3, untilShutdown=True, until=8640000000000000, channels=[
                    dict(name='studio_one', monitorId='one', state='live', scans=8+phase, lag=10),
                    dict(name='studio_two', state='offline' if not phase else 'waiting')]))
        if path == REVIEW:
            if malformed:
                return route.fulfill(json=dict(total=1, offset=0, bytes=12345, items=[]))
            if empty:
                return route.fulfill(json=dict(total=0, offset=0, bytes=0, items=[]))
            return route.fulfill(json=dict(total=1, offset=0, bytes=12345, items=[
                dict(id='synthetic-review', channel='studio_one', start=0, end=12, missing=True,
                     reason='Moment bewaren', quote='Voorbeeld')]))
        if path == '/api/five':
            return route.fulfill(json=dict(terms=[], topics=[], results=[], handle='', track=False))
        if path == '/api/studio-version':
            return route.fulfill(json={'current': True})
        return route.fulfill(json={'jobs': [], 'drafts': [], 'alerts': []})

    def settle():
        page.wait_for_function('fixture.pending === 0', polling=25)

    def tick(ms):
        nonlocal now
        now += ms
        page.clock.fast_forward(ms)
        settle()

    def wait_for_routes(ready):
        # Route dispatch runs in the driver while the browser clock is paused.
        for _ in range(100):
            if ready():
                return
            page.wait_for_timeout(10)
        raise AssertionError('mocked request did not reach the route handler')

    def preserved():
        check(page.locator('#channels5 strong').all_text_contents() == ['studio_one', 'studio_two'], 'channel names lost')
        check(page.input_value('#liveUrl') == DRAFT and page.is_visible('#groupFields52'), 'form lost')
        check(page.locator('#liveHistory5').evaluate('(e)=>e.open'), 'history collapsed')
        check(page.is_visible('#synthetic-review'), 'review lost')
        check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal page overflow')

    context.route('**/*', reply)
    try:
        page.goto(HOST + '/#live', wait_until='networkidle')
        assert not failures, failures
        assert page.is_visible('#live') and '1 in opname' in page.inner_text('#liveCount52')
        assert not page.is_visible('#error'), page.inner_text('#error')
        page.locator('#liveHistory5 summary').evaluate('(e)=>e.click()')
        page.fill('#liveUrl', DRAFT)
        preserved()
        offline = True
        tick(8100)
        failed = page.evaluate('fixture.failed')
        assert all([path, 'Failed to fetch'] in failed for path in (STATE, LIVE, REVIEW)), failed
        assert 'tijdelijk niet bereikbaar' in page.inner_text('#status5')
        assert 'onbekend' in page.inner_text('#liveCount52')
        preserved()
        check('8 scans' in page.inner_text('#channels5'), 'previous scan count lost')
        check('Offline' in page.inner_text('#channels5'), 'previous offline status lost')
        check(not page.is_visible('#error'), 'global error during stale status')
        page.locator('#status5 details summary').evaluate('(e)=>e.click()')
        tick(8100)
        preserved()
        check(page.locator('#status5 details').evaluate('(e)=>e.open'), 'diagnostics collapsed on retry')
        check('8 scans' in page.inner_text('#channels5'), 'second failure discarded evidence')
        check('Status onbekend' in page.inner_text('#channels5'), 'no stale label')
        check(page.locator('#channels5 [data-state=live]').count() == 0, 'old recording shown as current')
        check(page.locator('#channels5 small').count() == 2, 'missing or repeated previous state')
        # A user may try to submit while the read side is still unreachable.
        # The duration check must fail without posting the unfinished form.
        page.locator('#liveForm').evaluate('(f)=>f.requestSubmit()')
        settle()
        assert not writes, writes
        tick(61000)
        preserved()
        check(not page.is_visible('#error'), 'minute poll set a global error '+page.inner_text('#error'))
        offline, phase = False, 1
        for path in [STATE, LIVE, REVIEW]:
            held[path] = []
        # A burst of reconnect events and a timer tick must share each pending read.
        page.evaluate("()=>{ for(let i=0;i<5;i++)window.dispatchEvent(new Event('online')) }")
        now += 4000
        page.clock.fast_forward(4000)
        wait_for_routes(lambda: all(held.values()))
        pending = {key: len(rows) for key, rows in held.items()}
        check(all(size == 1 for size in pending.values()), 'concurrent GETs '+str(pending))
        routes = [route for rows in held.values() for route in rows]
        held.clear()
        for route in routes:
            reply(route, True)
        settle()
        preserved()
        check('9 scans' in page.inner_text('#channels5') and 'Wacht op opnameplek' in page.inner_text('#channels5'),
              'fresh status missing')
        check('1 in opname' in page.inner_text('#liveCount52'), 'recording evidence did not recover')
        check('hersteld' in page.inner_text('#status5').lower(), 'no explicit recovery')
        check('geeft geen antwoord' not in page.inner_text('#channelNote5'), 'failed check still claims to be offline')
        check('niet toegevoegd' in page.inner_text('#channelNote5').lower(), 'unsubmitted form unclear')
        check(not page.is_visible('#error'), 'global error remained after recovery')
        assert not writes, writes
        malformed = True
        tick(8100)
        preserved()
        check('onbekend' in page.inner_text('#liveCount52'), 'incomplete response accepted as empty')
        check('tijdelijk niet bereikbaar' in page.inner_text('#reviewShelf'), 'incomplete review accepted')
        malformed, empty = False, True
        tick(8100)
        check(page.locator('#channels5 strong').count() == 0, 'valid empty response left old channels')
        check('Geen kanalen gevolgd' in page.inner_text('#status5'), 'empty response not labelled')
        check('hersteld' in page.inner_text('#status5').lower(), 'empty response did not restore status')
        check('Geen momenten gevonden' in page.inner_text('#reviewShelf'), 'empty review recovery missing')
        check(page.locator('#synthetic-review').count() == 0, 'empty review retained old cards')
        check(page.input_value('#liveUrl') == DRAFT and page.is_visible('#groupFields52'), 'empty response discarded input')
        # A failed read and a successful empty read both have zero cards.
        # The visible text must distinguish them without a browser online event.
        offline = True
        tick(8100)
        assert page.locator('#channels5 strong').count() == 0
        assert 'onbekend' in page.inner_text('#liveCount52')
        assert 'tijdelijk niet bereikbaar' in page.inner_text('#status5')
        assert 'tijdelijk niet bereikbaar' in page.inner_text('#reviewShelf')
        offline = False
        tick(8100)
        assert page.locator('#channels5 strong').count() == 0
        assert 'Livestatus hersteld. Geen kanalen gevolgd.' in page.inner_text('#status5')
        assert 'Geen momenten gevonden' in page.inner_text('#reviewShelf')
        assert page.input_value('#liveUrl') == DRAFT
        assert not writes, writes
        # A new group requires review after the previous run ended. A rejected
        # confirmation must not replay even when an online event follows it.
        page.locator('#liveForm').evaluate('(f)=>f.requestSubmit()')
        settle()
        assert not writes, writes
        with page.expect_request(lambda r: r.url == HOST + LIVE and r.method == 'POST'):
            page.locator('#liveForm').evaluate('(f)=>{f.requestSubmit();f.requestSubmit()}')
        wait_for_routes(lambda: bool(pending_write))
        for request in pending_write:
            request.abort('connectionrefused')
        settle()
        assert 'Geen bevestiging' in page.inner_text('#channelNote5')
        page.evaluate("()=>window.dispatchEvent(new Event('online'))")
        tick(8100)
        check(writes == [(LIVE, 'POST')], 'uncertain action repeated '+str(writes))
        check(page.input_value('#liveUrl') == DRAFT, 'failed confirmation discarded input')
        check('Geen bevestiging' in page.inner_text('#error'), 'poll overwrote an unrelated action warning')
        assert not failures, failures
        print(width, 'failed reads', len(failed), 'pending', pending, 'writes', writes, 'issues', issues, flush=True)
        assert not issues, issues
    finally:
        context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--width', type=int, nargs='+', default=[1366, 390])
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True,
            args=['--disable-gpu', '--disable-background-networking', '--mute-audio', '--disable-sync'])
        try:
            for width in args.width:
                walk(browser, width)
        finally:
            browser.close()
