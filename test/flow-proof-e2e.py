"""Drive the real studio UI against synthetic, controllable job responses.

No launcher, production service, media, accounts or external requests. The only
server reads static UI code on loopback. Playwright intercepts every API operation.
"""
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SERVER = """
if(process.env.CLIPVERSE_TEST_RUN!=='1'||process.env.CLIPVERSE_CPU_ONLY!=='1')process.exit(2);
const express=require('express'),app=express();
const script=name=>(req,res)=>res.sendFile(require('path').resolve('lib',name));
app.get('/studio-captions.js',script('short-captions.js'));
app.get('/story-title.js',script('story-title.js'));
app.get('/name-review.js',script('name-review.js'));
app.get('/title-reference.js',(req,res)=>res.type('js').send('globalThis.clipverseTitleArt={}'));
app.use(express.static('public'));
const server=app.listen(0,'127.0.0.1',()=>console.log(server.address().port));
process.stdin.resume().once('end',()=>{server.closeAllConnections();server.close()});
"""


def walk(browser, host, width):
    phone=width<600
    context=browser.new_context(viewport={'width':width,'height':568 if width==320 else 844 if phone else 920},
                                is_mobile=phone,has_touch=phone,service_workers='block')
    context.set_default_timeout(5500)
    page=context.new_page()
    errors,posted,held,issues,previews=[],[],[],[],[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    def check(ok,message):
        if not ok:
            issues.append(message)
            print(width,'FAIL',message)
    def click(selector):
        control=page.locator(selector).first
        control.tap() if phone else control.click()
    def refresh():
        page.evaluate('() => refresh()')
    def overflow():
        return page.evaluate('() => document.documentElement.scrollWidth-innerWidth')
    source=dict(id='source',name='Wind over de dijk',media=dict(duration=46,width=320,height=180,audio=True))
    state=dict(jobs=[],sources=[],clips=[],monitors=[],downloads=[],trash=[],savedLinks=[],
               hardware=dict(threads=1,ramGB=4),capabilities=dict(urls=True))
    meta=dict(url=host+'/synthetic',platform='Lokaal',kind='video',liveStatus='video',title=source['name'])
    def reply(route):
        request=route.request
        if not request.url.startswith(host+'/'):
            errors.append('outside request blocked')
            return route.abort()
        path=urlsplit(request.url).path
        if not path.startswith('/api/'):
            return route.continue_()
        if path=='/api/publishing/planAlerts':
            return route.fulfill(json=[])
        if path.endswith('/video'):
            previews.append(request.url)
            # Exercise the recovery message without a decoder or a large fixture.
            return route.fulfill(status=404,body='')
        if request.method=='POST':
            posted.append((path,request.post_data_json))
        if path=='/api/state':
            return route.fulfill(json=state)
        if path=='/api/studio-version':
            return route.fulfill(json={'current':True})
        if path.startswith('/api/delivery/') and path.endswith('/plan'):
            key=path.split('/')[-2]
            clip=next(c for c in state['clips'] if c['id']==key)
            assert request.post_data_json=={'revision':clip['revision'],'artifact':clip['export']['artifact']}
            return route.fulfill(json={'id':key,'revision':clip['revision'],'name':key+'.mp4'})
        if path=='/api/clips/secondary/favorite':
            clip=state['clips'][1]
            clip['favorite']=not clip.get('favorite',False)
            return route.fulfill(json=clip)
        if path=='/api/delivery/secondary/status':
            assert request.post_data_json=={'revision':4,'artifact':'original-secondary'}
            return route.fulfill(status=409,json={'error':'De export is gewijzigd.'})
        if path in ('/api/urls/recognize','/api/urls/inspect'):
            return route.fulfill(json=meta)
        if path=='/api/urls/generate':
            assert request.post_data_json['url']==meta['url']
            assert request.post_data_json['selection']=='3'
            n=sum(key==path for key,_ in posted)-2
            if n<0:
                return route.abort('connectionfailed')
            if not n:
                return route.fulfill(status=409,json={'error':'Deze bron is tijdelijk vergrendeld.'})
            job=dict(id='analysis'+str(n),type='url',url=meta['url'],status='running',
                     name=source['name'],clipIds=[],stage='Video ophalen',downloadProgress=32)
            if n in (1,3):
                held.append((route,job))
                return
            state['jobs'].insert(0,job)
            return route.fulfill(status=202,json=job)
        if path=='/api/jobs/analysis1/cancel':
            return route.fulfill(json={'id':'analysis1'})
        if path=='/api/clips/target/export':
            assert request.post_data_json=={'revision':4}
            n=sum(key==path for key,_ in posted)
            export=dict(id='render'+str(n),type='export',sourceId='source',clipIds=['target'],
                        stage='Video-editor',status='running',progress=42)
            state['jobs'].insert(0,export)
            return route.fulfill(status=202,json=export)
        if request.method!='GET':
            errors.append('unexpected request '+path)
            return route.abort()
        return route.fulfill(json={'jobs':[],'drafts':[],'alerts':[]})
    context.route('**/*',reply)
    try:
        page.goto(host+'/#home',wait_until='networkidle')
        assert not errors,errors
        click('#primaryNav a[href="#queue"]')
        click('#queueKinds [data-kind=analysis]')
        click('#primaryNav a[href="#home"]')
        page.fill('#url',meta['url'])
        click('#intakeOptions summary')
        page.select_option('#selection','3')
        click('#generate')
        page.wait_for_selector('#error:visible')
        assert 'Geen bevestiging' in page.inner_text('#recognized')
        refresh()
        assert sum(path.endswith('/generate') for path,_ in posted)==1
        click('#generate')
        page.wait_for_selector('#error:visible')
        assert 'vergrendeld' in page.inner_text('#error')
        assert 'Import niet gestart' in page.inner_text('#recognized')
        with page.expect_request(host+'/api/urls/generate'):
            click('#generate')
        refresh()  # a poll can arrive before the first import request returns
        check(all(page.is_disabled(s) for s in ('#generate','#prepareLink')),'double submission possible')
        page.evaluate("() => document.querySelector('#linkForm').requestSubmit()")
        refresh()
        assert sum(path.endswith('/generate') for path,_ in posted)==3
        route,job=held.pop()
        state['jobs'].append(job)
        route.fulfill(status=202,json=job)
        pending='#importProgress [data-task=analysis1]'
        page.wait_for_selector(pending)
        assert source['name'] in page.inner_text(pending)
        assert '32% van dit downloaddeel' in page.inner_text(pending)
        with page.expect_response(host+'/api/jobs/analysis1/cancel'):
            click(pending+' [data-cancel]')
        job.update(downloadProgress=35)
        refresh()
        check(page.is_disabled(pending+' [data-cancel]'),'cancel re-enabled before terminal status')
        assert 'Annulering aangevraagd' in page.inner_text(pending)
        job.update(status='cancelled',stage='Geannuleerd')
        refresh()
        page.wait_for_selector('#recovery:visible')
        assert page.is_enabled('#generate')
        click('#recovery button')
        page.wait_for_selector('#importProgress [data-task=analysis2]')
        current=state['jobs'][0]
        current.update(stage='Transcriptie',analysisPercent=50,readPosition=dict(seconds=23,total=46))
        refresh()
        assert 'Spraak tot 00:00:23 van 00:00:46' in page.inner_text('#importProgress')
        check(overflow()<=0,'home overflow')
        state['sources'].append(source)
        for key in ('target','secondary'):
            state['clips'].append(dict(id=key,sourceId='source',title='Dijk '+key,revision=4,
                                       start=0,end=9,captions=[],segments=[dict(start=0,end=9)],
                                       export=dict(file=key+'.mp4',revision=4,artifact='original-'+key,media={'duration':9})))
        current.update(status='done',stage='Gereed',sourceId='source',clipIds=['target','secondary'])
        refresh()
        card='#clips [data-clip=target]'
        page.wait_for_selector(card)
        assert page.locator('#clips [data-clip]').count()==2
        assert page.inner_text('#library h1')=='Je 2 clips zijn klaar'
        page.wait_for_function("() => document.activeElement?.dataset.libraryPlay==='target'")
        watch=page.locator(card+' .cvWatch').bounding_box()
        assert 0<watch['y'] and watch['y']+watch['height']<=page.viewport_size['height']
        assert not previews
        if phone:
            click(card+' [data-library-play]')
        else:
            page.keyboard.press('Enter')
        player='#collectionPlayer'
        page.wait_for_selector(player+' [data-library-close]')
        page.wait_for_function("""() => document.querySelector('#collectionPlayer [role=status]')
            ?.textContent.includes('niet beschikbaar')""")
        assert previews[0].endswith('/target/video?v=4&artifact=original-target')
        next_clip=player+' [data-review-step="1"]'
        click(next_clip)
        assert page.is_visible(player+' [data-edit=secondary]')
        assert page.is_disabled(next_clip)
        download=player+' a[download]'
        page.wait_for_selector(download+'[href]')
        assert page.inner_text(download+' small')=='secondary.mp4'
        assert page.get_attribute(download,'href')=='/api/delivery/secondary/download?revision=4&artifact=original-secondary'
        assert page.get_attribute(player+' [data-reveal=secondary]','data-artifact')=='original-secondary'
        star=player+' [data-review-favorite=secondary]'
        click(star)
        page.wait_for_selector(star+'[aria-pressed=true]:enabled')
        assert page.is_visible(player+' video')
        assert sum(path.endswith('/favorite') for path,_ in posted)==1
        assert overflow()<=0
        # A same-revision rerender during review cannot silently replace the first file.
        state['clips'][0]['export']['artifact']='new-target'
        refresh()
        click(player+' [data-review-step="-1"]')
        assert 'gewijzigd' in page.inner_text(player+' [role=status]')
        assert page.is_visible(player+' [data-edit=secondary]')
        # A stale saved-file action must not ask the OS to open a replacement.
        state['clips'][1]['export']['artifact']='new-secondary'
        refresh()
        assert not page.is_visible(download)
        assert not page.get_attribute(download,'href')
        click(player+' [data-reveal=secondary]')
        page.wait_for_selector('#cvDelivery button:has-text("Huidige versie bekijken")')
        assert not any(path.endswith('/reveal') for path,_ in posted)
        page.keyboard.press('Escape')
        click('#clips [data-library-play=secondary]')
        page.wait_for_selector(download+'[href]')
        assert 'artifact=new-secondary' in page.get_attribute(download,'href')
        page.keyboard.press('Escape')
        page.wait_for_function("() => document.activeElement?.dataset.libraryPlay==='secondary'")
        click('#showResultTools')
        page.fill('#clipSearch','target')
        assert page.locator('#clips [data-clip]').count()==1
        click('#showResultTools')
        assert page.locator('#clips [data-clip]').count()==2
        click(card+' [data-select]')
        click(card+' details[data-key=actions]>summary')
        click(card+' [data-export]')
        follow=page.locator(card).get_by_text('Bekijk voortgang',exact=False)
        follow.wait_for(state='visible')
        assert page.inner_text('#library h1')=='Clips in bewerking'
        check(overflow()<=0,'export controls overflow')
        follow.tap() if phone else follow.click()
        page.wait_for_selector('#queue:visible')
        task='#allJobs [data-task=render1]'
        check(page.locator(task).is_visible(),'analysis filter hides requested export')
        assert page.evaluate("() => document.activeElement?.dataset.task==='render1'")
        assert 'Dijk target' in page.inner_text(task)
        assert '42%' in page.inner_text(task)
        check(overflow()<=0,'queue overflow')
        if not phone:
            page.locator(task+' [data-cancel]').focus()
        state['jobs'][0].update(status='cancelled',stage='Geannuleerd')
        refresh()
        if not phone:
            check(page.evaluate("() => document.activeElement?.dataset.task==='render1'"),
                  'cancel focus moved away from its task')
        assert page.locator(task+' [data-export=target]').is_visible()
        assert sum(path.endswith('/cancel') for path,_ in posted)==1
        assert sum(path.endswith('/export') for path,_ in posted)==1
        assert sum(path.endswith('/generate') for path,_ in posted)==4
        click(task+' [data-export=target]')
        retried='#allJobs [data-task=render2]'
        page.wait_for_selector(retried)
        final=dict(revision=4,artifact='verified-synthetic-result')
        state['jobs'][0].update(status='done',stage='Gereed',output=final)
        state['clips'][0]['export']=dict(**final,file='fixture.mp4',media={'duration':9})
        refresh()
        assert page.locator(retried+' [data-play-delivery=target]').get_attribute('data-artifact')==final['artifact']
        assert 'MP4 beschikbaar' in page.inner_text(retried)
        assert page.locator(task+' [data-play-delivery=target]').inner_text()=='Huidige versie bekijken'
        click('#primaryNav a[href="#library"]')
        assert page.locator(card+' [data-select]').is_checked()
        assert page.is_enabled('#downloadAll')
        check(overflow()<=0,'library overflow')
        # A late acknowledgement must not take over a newly typed input.
        click('#primaryNav a[href="#home"]')
        with page.expect_request(host+'/api/urls/generate'):
            click('#generate')
        page.fill('#url',host+'/different')
        assert page.is_enabled('#generate')
        route,job=held.pop()
        state['jobs'].insert(0,job)
        route.fulfill(status=202,json=job)
        refresh()
        assert page.is_enabled('#generate')
        assert not page.locator('#importProgress [data-task]').count()
        assert page.input_value('#url')==host+'/different'
        assert not errors,errors
        print(width,'final status',len(issues),'issues')
        return issues
    finally:
        context.close()


if __name__=='__main__':
    os.environ.update(CLIPVERSE_TEST_RUN='1',CLIPVERSE_CPU_ONLY='1',CLIPVERSE_OFFLINE='1')
    process=subprocess.Popen(['node','-e',SERVER],cwd=ROOT,stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE,text=True)
    try:
        host='http://127.0.0.1:'+str(int(process.stdout.readline()))
        with sync_playwright() as pw:
            edge=pw.chromium.launch(channel='msedge',headless=True,args=[
                '--disable-gpu','--disable-background-networking','--mute-audio','--renderer-process-limit=1'])
            try:
                findings=[issue for width in (1370,390,320) for issue in walk(edge,host,width)]
                assert not findings,findings
            finally:
                edge.close()
    finally:
        process.stdin.close()
        process.wait(timeout=6)
