"""Settings form against delayed and failed local fixture writes. No real service or network."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HOST='http://127.0.0.1:49837'
OUT=ROOT/'test-output'/'settings-route27'
LIB={'/studio-captions.js':'short-captions.js','/name-review.js':'name-review.js','/story-title.js':'story-title.js'}

def exercise(browser,w,h):
    ctx=browser.new_context(viewport=dict(width=w,height=h),is_mobile=w<600,has_touch=w<600,locale='nl-NL',service_workers='block')
    ctx.set_default_timeout(6000)
    p=ctx.new_page()
    settings=dict(channels=2,networkMbps=25,mode='balanced',gpu=False,cpuThreads=2,
                  bufferMinutes=10,skipBreaks=True,reserveGiB=5,maxStorageGiB=0,gamingMode=False)
    state=dict(settings=settings,hardware=dict(threads=4,ramGB=8),capabilities=dict(urls=True),
               monitors=[],downloads=[],jobs=[],sources=[],clips=[],trash=[],savedLinks=[])
    errors,held,writes=[],[],[]
    fail_read=False
    p.on('pageerror',lambda error:errors.append(str(error)))
    def reply(route):
        req=route.request
        path=urlsplit(req.url).path
        if not req.url.startswith(HOST+'/'):
            errors.append('outside request blocked')
            return route.abort()
        if path=='/api/settings' and req.method=='PUT':
            writes.append(req.post_data_json)
            held.append(route)
            return
        if path=='/api/publishing/planAlerts':return route.fulfill(json=[])
        if req.method!='GET':
            errors.append('unexpected write '+path)
            return route.abort()
        if path=='/api/state':
            if fail_read:return route.fulfill(status=503,json={'error':'Tijdelijk offline'})
            return route.fulfill(json=state)
        if path=='/api/five':return route.fulfill(json=dict(terms=[],topics=[],results=[],track=False,handle=''))
        if path=='/api/studio-version':return route.fulfill(json={'current':True})
        if path.startswith('/api/'):return route.fulfill(json={'jobs':[],'drafts':[],'alerts':[]})
        if path=='/title-reference.js':return route.fulfill(body='globalThis.clipverseTitleArt={}',content_type='text/javascript')
        if path in LIB:return route.fulfill(path=ROOT/'lib'/LIB[path],content_type='text/javascript')
        file=(ROOT/'public'/(path[1:] or 'index.html')).resolve()
        if not file.is_relative_to(ROOT/'public') or not file.is_file():
            errors.append('missing '+path)
            return route.fulfill(status=404,body='')
        return route.fulfill(path=file)
    ctx.route('**/*',reply)
    mode='#resourceForm [name=mode]'
    network='#resourceForm [name=networkMbps]'
    button='#resourceForm .prefSave button'
    def tab_to(selector):
        for _ in range(45):
            if p.locator(selector+':focus').count():return
            p.keyboard.press('Tab')
        raise AssertionError('Cannot reach '+selector)
    def send():
        tab_to(button)
        with p.expect_request(HOST+'/api/settings'):
            p.keyboard.press('Enter')
        # The request event may precede the route callback. Dispatch events
        # until that one save reaches the fixture. Never resubmit the form.
        for _ in range(100):
            if held:break
            p.wait_for_timeout(10)
        assert len(held)==1
    def saved():
        route=held.pop()
        settings.update(writes[-1])
        route.fulfill(json=settings)
        p.wait_for_selector(button+':enabled')
    def snap(label):
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.screenshot(path=OUT/f'{w}-{label}.png',animations='disabled')
    try:
        p.goto(HOST+'/#home',wait_until='networkidle')
        tab_to('#moreTools summary')
        p.keyboard.press('Enter')
        tab_to('#moreTools a[href="#settings"]')
        p.keyboard.press('Enter')
        p.wait_for_selector('#settings:visible')
        tab_to(mode)
        p.keyboard.press('End')
        assert p.input_value(mode)=='quality'
        send()
        assert p.is_disabled(button)
        tab_to(mode)
        p.keyboard.press('Home')
        assert p.input_value(mode)=='eco'
        p.evaluate('refresh()')
        snap('pending')
        saved()
        p.evaluate('refresh()')
        snap('ack')
        assert p.input_value(mode)=='eco' and settings['mode']=='quality'
        assert writes==[{'mode':'quality'}]
        assert 'niet opgeslagen' in p.inner_text('#prefStatus')
        # A poll updates other controls. It must leave the unsaved mode alone.
        settings['channels']=4
        p.evaluate('refresh()')
        assert p.input_value('#resourceForm [name=channels]')=='4' and p.input_value(mode)=='eco'
        send()
        p.evaluate("document.querySelector('#resourceForm').requestSubmit()")
        assert len(writes)==2
        held.pop().fulfill(status=503,json={'error':'Tijdelijk niet beschikbaar'})
        p.wait_for_selector('#prefStatus[data-state=error]')
        assert 'mislukt' in p.inner_text('#prefStatus') and p.input_value(mode)=='eco'
        assert p.locator(button+':focus').count()==1
        snap('failed')
        send()
        held.pop().abort('connectionfailed')
        p.wait_for_selector('#prefStatus[data-state=error]')
        assert 'Geen bevestiging' in p.inner_text('#prefStatus')
        p.evaluate('refresh()')
        assert p.input_value(mode)=='eco' and settings['mode']=='quality'
        send()
        fail_read=True
        saved()
        fail_read=False
        assert p.inner_text('#prefStatus')=='Opgeslagen'
        assert writes[1:]==[{'mode':'eco'}]*3
        tab_to(network)
        p.keyboard.press('Control+a')
        p.keyboard.type('17')
        send()
        saved()
        p.reload(wait_until='networkidle')
        assert p.input_value(mode)=='eco' and p.input_value(network)=='17'
        assert p.input_value('#resourceForm [name=channels]')=='4'
        assert writes[4:]==[{'networkMbps':17}] and not held
        # A dropped acknowledgement can still mean the server applied the change.
        tab_to(mode)
        p.keyboard.press('End')
        send()
        tab_to(mode)
        p.keyboard.press('Home')
        settings.update(writes[-1])
        held.pop().abort('connectionfailed')
        p.wait_for_selector('#prefStatus[data-state=error]')
        p.evaluate('refresh()')
        assert p.input_value(mode)=='eco' and settings['mode']=='quality'
        send()
        saved()
        assert settings['mode']=='eco' and writes[5:]==[{'mode':'quality'},{'mode':'eco'}]
        # A no-op Enter must not trigger an extra save.
        p.keyboard.press('Enter')
        tab_to('#resourceForm [name=gpu]')
        p.keyboard.press('Space')
        send()
        saved()
        assert writes[7:]==[{'gpu':True}]
        assert not errors,errors
        print(w,writes,'OK')
    finally:
        ctx.close()

if __name__=='__main__':
    os.environ.update(CLIPVERSE_TEST_RUN='settingsroute27',CLIPVERSE_TEST_PORT='49837',CLIPVERSE_CPU_ONLY='1',CLIPVERSE_OFFLINE='1')
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',headless=True,args=['--disable-gpu','--disable-background-networking','--mute-audio','--renderer-process-limit=1','--disable-sync'])
        try:
            for w,h in [(320,568),(390,844),(1440,900)]:exercise(browser,w,h)
        finally:browser.close()
