"""Exercise the actual page, keyboard routes and dialogs in an offline Edge context."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HOST='http://127.0.0.1:49837'
LIB={'/studio-captions.js':'short-captions.js','/name-review.js':'name-review.js','/story-title.js':'story-title.js'}

def exercise(browser,w,h):
    ctx=browser.new_context(viewport=dict(width=w,height=h),is_mobile=w<600,has_touch=w<600,locale='nl-NL',service_workers='block')
    ctx.set_default_timeout(6000)
    p=ctx.new_page()
    settings=dict(channels=2,networkMbps=25,mode='balanced',gpu=False,cpuThreads=2,
                  bufferMinutes=10,skipBreaks=True,reserveGiB=5,maxStorageGiB=0,gamingMode=False)
    state=dict(settings=settings,hardware=dict(threads=4,ramGB=8),capabilities=dict(urls=True),
               monitors=[],downloads=[],jobs=[],sources=[],clips=[],trash=[],savedLinks=[])
    errors,requests=[],[]
    version={'current':True,'version':'test-a'}
    p.on('pageerror',lambda error:errors.append(str(error)))
    def reply(route):
        req=route.request
        path=urlsplit(req.url).path
        if not req.url.startswith(HOST+'/'):
            errors.append('outside request blocked')
            return route.abort()
        if path=='/api/publishing/planList':return route.fulfill(json={'jobs':[],'drafts':[]})
        requests.append(path)
        if path=='/api/publishing/planAlerts':return route.fulfill(json=[])
        if req.method!='GET':
            errors.append('unexpected write '+path)
            return route.abort()
        if path=='/api/state':
            return route.fulfill(json=state)
        if path=='/api/live-review':return route.fulfill(json=dict(items=[],offset=0,total=0,bytes=0))
        if path=='/api/hardware':return route.fulfill(json=dict(cpu=28))
        if path=='/api/five':return route.fulfill(json=dict(terms=[],topics=[],results=[],track=False,handle=''))
        if path=='/api/studio-version':return route.fulfill(json=version)
        if path.startswith('/api/'):return route.fulfill(json={'jobs':[],'drafts':[],'alerts':[]})
        if path=='/title-reference.js':return route.fulfill(body='globalThis.clipverseTitleArt={}',content_type='text/javascript')
        if path.endswith('.mp3'):return route.fulfill(status=204,body='')
        if path in LIB:return route.fulfill(path=ROOT/'lib'/LIB[path],content_type='text/javascript')
        file=(ROOT/'public'/(path[1:] or 'index.html')).resolve()
        if not file.is_relative_to(ROOT/'public') or not file.is_file():
            errors.append('missing '+path)
            return route.fulfill(status=404,body='')
        return route.fulfill(path=file)
    ctx.route('**/*',reply)
    p.goto(HOST+'/',wait_until='networkidle')
    nav=p.locator('#primaryNav')
    links=nav.locator('a').evaluate_all("aa=>aa.map(a=>a.hash)")
    expected={'#home','#library','#live','#queue','#batch','#calendar','#insights','#edit',
              '#settings','#sounds','#templates','#cinematic','#watermark'}
    assert len(links)==len(expected) and set(links)==expected,links
    def ready(url):
        p.wait_for_function('hash=>location.hash===hash&&document.body.dataset.view===hash.slice(1)',arg=url)
        assert p.locator('#primaryNav a[aria-current=page]').count()==1
        assert p.locator('main > .view:visible').count()==1
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),(w,url)
        dup=p.evaluate("""()=>{let ids=Array.from(document.querySelectorAll('[id]'),e=>e.id).filter(Boolean);
            return ids.filter((id,i)=>ids.indexOf(id)!==i)}""")
        assert not dup,(url,dup)
    def enter(a):
        a.wait_for(state='visible')
        a.focus()
        p.keyboard.press('Enter')
    for url in links[1:]+links[:1]:
        a=nav.locator('a[href="'+url+'"]')
        if not a.is_visible():enter(nav.locator('summary'))
        enter(a)
        ready(url)
        assert a.get_attribute('aria-current')=='page',url
        p.keyboard.press('Tab')
        place=p.evaluate("""()=>{let e=document.activeElement,r=e.getBoundingClientRect();
          return [e.closest('.view')?.id||'-',e.id||e.tagName,r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1]}""")
        assert place[2],(w,url,place)
        if url=='#settings':
            p.wait_for_function("document.querySelector('#measuredUsage').textContent.includes('28%')",timeout=3000)
        if url=='#edit':
            enter(p.locator('#edit a[href="#library"]:visible').first)
            ready('#library')
        if url=='#templates':
            btn=p.locator('#openMotion')
            btn.evaluate("e=>{for(let node=e;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true}")
            enter(btn)
            box=p.locator('#motionProject')
            box.wait_for(state='visible')
            new=p.frame_locator('#motionLatest')
            new.locator('#version').click()
            p.frame_locator('#motionOriginal').locator('#version').click()
            assert p.locator('#motionLatest').is_visible()
            assert not p.locator('#motionOriginal').is_visible()
            p.keyboard.press('Escape')
            box.wait_for(state='hidden')
    assert '/api/hardware' in requests
    p.locator('#url').evaluate("e=>e.value='https://youtu.be/abcd1234XYZ'")
    for url,view in [('create','create'),('home','home'),('mine','library'),('projects','library'),('invalid','home')]:
        p.evaluate('h=>location.hash=h',url)
        p.wait_for_function('id=>document.body.dataset.view===id',arg=view)
        if view=='home':ready('#home')
        assert p.locator('#quickImport').count()==1
        assert p.locator('#url').input_value().endswith('abcd1234XYZ')
    version['version']='test-b'
    p.evaluate("window.dispatchEvent(new Event('online'))")
    refresh=p.locator('[data-refresh-studio]')
    refresh.wait_for(state='visible')
    p.evaluate("()=>{window.saveBeforeRestart=async()=>{throw Error('Unsaved edits')}}")
    refresh.click()
    p.wait_for_function("document.querySelector('#error').textContent.includes('Unsaved edits')")
    assert refresh.is_enabled()
    assert p.locator('#url').input_value().endswith('abcd1234XYZ')
    assert not errors,errors
    print('PASS',w,len(links),'navigation links, editor exit, settings, Motion and aliases',flush=True)
    ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='msedge',headless=True,args=['--disable-gpu','--mute-audio'])
    for w,h in [(1366,768),(390,844),(320,640)]:exercise(browser,w,h)
    browser.close()
