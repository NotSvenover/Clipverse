"""Offline regression for displaced exports, older layouts and a missing source.

Run with the same Python/Edge setup as export-history-e2e.py. Only generated
files in the fresh fixture are moved. No configured desktop folder is used.
"""
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
from time import monotonic, sleep

base = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))
out = base['OUT']


def focus(page, locator, limit=24):
    locator.wait_for(state='visible')
    for _ in range(limit):
        if locator.evaluate('el=>el===document.activeElement'):
            return
        page.keyboard.press('Tab')
    raise AssertionError('Cannot reach '+str(locator)+' using Tab')


def exercise(page, api, clip_id, _words):
    root = out/'api'/'exports'
    route = '/api/clips/'+clip_id
    files = '/api/delivery/'+clip_id
    headers = {'Origin':api.get('/api/state').url.split('/api/')[0]}
    dialog = page.locator('#cvDelivery')

    def state():
        return api.get('/api/state',headers={'X-CV-Layout':'compact'}).json()

    def action(name, data, status=200):
        result = api.post(files+'/'+name, headers=headers, data=data)
        assert result.status == status, (name,result.status,result.text())
        return result.json()

    def export(ratio,zone,duration,fps,bitrate):
        clip = state()['clips'][0]
        settings = dict(revision=clip['revision'], start=0, end=duration,
                        segments=[dict(start=0,end=duration)], layout='fit', safeZone=zone,
                        outputSize=720,outputRatio=ratio,outputFps=fps,bitrate=bitrate,
                        captions=clip['captions'],hideCaptions=True,normalizeAudio=False)
        edited = api.patch(route,data=settings)
        assert edited.ok, edited.text()
        revision = edited.json()['revision']
        action('settings',dict(revision=revision,mode='library',name='Episode'))
        result = api.post(route+'/export',data=dict(revision=revision))
        assert result.status == 202, result.text()
        job_id = result.json()['id']
        deadline = monotonic()+60
        while monotonic()<deadline:
            data = state()
            job = next(item for item in data['jobs'] if item['id']==job_id)
            if job['status']=='done':
                saved = data['clips'][0]
                video = saved['export']
                assert video['encoder']=='libx264' and video['delivery']['filename']=='Episode.mp4'
                assert video['revision']==revision and video['media']['fps']==fps
                assert (saved['safeZone'],saved['outputRatio'],saved['bitrate'])==(zone,ratio,bitrate)
                return job, video
            assert job['status'] in ['running','queued'], job.get('error')
            sleep(.25)
        raise AssertionError('The fixture render did not finish in one minute')

    def keyboard_button(label):
        focus(page,dialog.get_by_role('button',name=label,exact=True))
        page.keyboard.press('Enter')

    def open_from_queue(locator):
        focus(page,locator,80)
        page.keyboard.press('Enter')
        dialog.wait_for(state='visible')

    def playing():
        page.wait_for_function('document.querySelector("#cvDelivery video")?.currentTime>0')

    def close():
        page.keyboard.press('Escape')
        dialog.wait_for(state='hidden')

    first, a = export('9:16','tiktok',1.25,24,3)
    original = root/a['file']
    before = original.read_bytes()
    # Relinking accepts .MP4 too. The history player must use that exact path.
    right,wrong = [out/folder/'Episode.MP4' for folder in ('correct','other')]
    for path in (right,wrong):
        path.parent.mkdir()
    original.rename(right)
    wrong.write_bytes(before[:-1]+bytes([before[-1]^1]))
    missing = action('status',first['output'])
    assert missing['state']=='missing' and missing['canRelink']
    action('relink',{**first['output'],'receipt':missing['receipt'],'path':str(wrong)},409)
    assert action('status',first['output'])['receipt']==missing['receipt']
    page.goto('/#queue',wait_until='networkidle')
    open_from_queue(page.locator('[data-task="'+first['id']+'"] [data-delivery]'))
    focus(page,dialog.get_by_placeholder('Plak hier het pad van de MP4'))
    page.keyboard.insert_text('"'+str(right)+'"')
    page.keyboard.press('Enter')
    keyboard_button('Herstel in Mijn clips')
    dialog.locator('video').wait_for()
    assert original.read_bytes()==before==right.read_bytes()
    assert wrong.read_bytes()!=before
    keyboard_button('Afspelen')
    playing()
    close()
    print('PASS same-name rejection, quoted path, keyboard relink, restore and playback',flush=True)

    second, b = export('1:1','shorts',1.6,25,4)
    latest, c = export('16:9','reels',2,24,5)
    assert len({a['artifact'],b['artifact'],c['artifact']})==3
    # Displace the internal file again after a later cut. Its verified external
    # twin is still available. Also detach only the generated fixture source.
    original.rename(out/'detached-first.mp4')
    original.write_bytes(wrong.read_bytes())
    assert api.get(files+'/history/'+first['id'],headers=headers).status==404
    original.rename(out/'impostor.mp4')
    source, = list((out/'api'/'uploads').iterdir())
    assert source.read_bytes()==(out/'input.mp4').read_bytes()
    source.rename(out/'detached-source.mp4')
    detached = state()
    assert detached['sources'][0]['missing']
    # An editor left open before the source was moved can still ask the server
    # to render. Do not start a broken job or mutate the saved revision.
    for operation in ['preview','export','style-preview']:
        response = api.post(route+'/'+operation,headers=headers,data=dict(revision=c['revision'],preset='viral-streamer'))
        assert response.status == 409, (operation,response.status,response.text()[:120])
        message = response.json()['error']
        assert 'Bron koppelen' in message and 'Mijn clips' in message and str(out) not in message
    # The relink route only accepts an absent source. An empty placeholder
    # must explain the difference and remain untouched.
    source.touch()
    empty = api.post(route+'/export',headers=headers,data=dict(revision=c['revision']))
    assert empty.status==409 and 'leeg' in empty.json()['error']
    assert source.stat().st_size==0
    source.rename(out/'empty-placeholder.mp4')
    assert state()['clips']==detached['clips']
    assert len(state()['jobs'])==len(detached['jobs'])
    page.reload(wait_until='networkidle')
    for job,asset,content,dimensions in [(first,a,before,[720,1280]),(second,b,(root/b['file']).read_bytes(),[720,720])]:
        path = files+'/history/'+job['id']
        full = api.get(path,headers=headers)
        assert full.status==200,('historical playback',asset['revision'],full.status)
        assert full.body()==content
        part = api.get(path,headers={**headers,'Range':'bytes=11-53'})
        assert part.status==206 and part.body()==content[11:54]
        row = page.locator('[data-past-export="'+job['id']+'"]')
        open_from_queue(row)
        playing()
        assert dialog.locator('video').evaluate('v=>[v.videoWidth,v.videoHeight]')==dimensions
        close()
        assert row.evaluate('el=>document.activeElement===el')

    current = page.locator('[data-task="'+latest['id']+'"] [data-play-delivery]')
    open_from_queue(current)
    playing()
    assert dialog.locator('video').evaluate('v=>[v.videoWidth,v.videoHeight]')==[1280,720]
    assert c['artifact'] in dialog.locator('video').get_attribute('src')
    assert not dialog.get_by_role('button',name='Bewerken',exact=True).count()
    with page.expect_file_chooser() as picker:
        keyboard_button('Bron koppelen')
    picker.value.set_files(out/'input.mp4')
    focus(page,page.locator('#clipChoices').get_by_role('button',name='Opslaan in Mijn clips',exact=True))
    page.once('dialog',lambda msg: msg.accept() if msg.type=='confirm' and 'bestand mag opslaan' in msg.message else msg.dismiss())
    with page.expect_response('**/api/sources') as saved:
        page.keyboard.press('Enter')
    assert saved.value.ok,saved.value.text()
    page.wait_for_function('state.sources.length===1 && !state.sources[0].missing')
    assert state()['clips'][0]['export']['artifact']==c['artifact']

    # Replacing the moved copy must not resurrect the impostor through a cached seek.
    right.write_bytes(wrong.read_bytes())
    assert api.get(files+'/history/'+first['id'],headers=headers).status==404
    assert api.get(files+'/history/'+second['id'],headers=headers).body()==(root/b['file']).read_bytes()
    right.write_bytes(before)


def verify_restart(env):
    child_env = dict(os.environ,CLIPVERSE_TEST_RUN=base['RUN'],CLIPVERSE_CPU_ONLY='1')
    with subprocess.Popen(['node','-e',env['START']],cwd=base['ROOT'],env=child_env,
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,creationflags=env['FLAGS']) as server:
        try:
            line = next(line for line in server.stdout if line.startswith('READY '))
            port = int(line.split()[1])
            def read(url):
                conn = HTTPConnection('127.0.0.1',port,timeout=5)
                try:
                    conn.request('GET',url,headers={'Origin':f'http://127.0.0.1:{port}'})
                    result = conn.getresponse()
                    assert result.status==200,(url,result.status)
                    return result.read()
                finally:
                    conn.close()
            state = json.loads(read('/api/state'))
            clip, = state['clips']
            assert (clip['safeZone'],clip['outputRatio'],clip['bitrate'])==('reels','16:9',5)
            assert not state['sources'][0].get('missing')
            jobs = sorted((j for j in state['jobs'] if j['type']=='export'),key=lambda j:j['output']['revision'])
            assert len(jobs)==3 and jobs[-1]['output']['artifact']==clip['export']['artifact']
            url = '/api/delivery/'+clip['id']+'/history/'
            assert read(url+jobs[0]['id'])==(out/'detached-first.mp4').read_bytes()
            assert read(url+jobs[1]['id'])==(out/'api'/'exports'/f"clip-{clip['id']}-{jobs[1]['output']['revision']}.mp4").read_bytes()
            print('PASS persisted source, current settings and both prior exports after server restart')
        finally:
            server.stdin.close()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.terminate()
                raise


if __name__=='__main__':
    parent = (base['ROOT']/'test-output').resolve()
    assert out.resolve()==parent/base['RUN'] and not out.exists()
    print('Isolated run',base['RUN'],flush=True)
    runner = base['run']
    env = runner.__globals__
    if os.name=='nt':
        env['FLAGS'] = subprocess.CREATE_NO_WINDOW | subprocess.IDLE_PRIORITY_CLASS
    guard = """
const path=require('node:path'), media=require('./lib/media');
const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN,'api');
if(process.env.CLIPVERSE_CPU_ONLY!=='1'||media.scratchDirectory()!==path.join(dir,'tmp')||
   path.relative(path.join(dir,'clipverse.sqlite'),db.prepare('PRAGMA database_list').get().file))throw Error('Isolation failed');
media.configure({threads:()=>1,mode:()=>'eco'});
"""
    marker = 'const server=app.listen'
    assert env['START'].count(marker)==1
    env['START'] = env['START'].replace(marker,guard+marker)
    try:
        runner(exercise,'moved exports, multiple older formats, keyboard and source recovery')
        verify_restart(env)
    finally:
        if out.exists():
            assert out.resolve()==parent/base['RUN']
            shutil.rmtree(out)
