"""Local editor round trip. Only speech recognition is replaced with fixed cues."""
import os
from pathlib import Path
import runpy
import shutil
import subprocess


here = Path(__file__).parent
fixture = runpy.run_path(str(here/'caption-edit-e2e.py'))
ui = runpy.run_path(str(here/'versions-e2e.py'))


def exercise(page, api, clip_id, _words):
    endpoint = '/api/clips/'+clip_id
    versions = endpoint+'/versions'

    def doc(revision):
        response = api.get(versions+'/'+str(revision))
        assert response.ok, response.text()
        return response.json()['doc']

    def save(clip, **fields):
        response = api.patch(endpoint,data={**clip,**fields})
        assert response.ok, response.text()
        return response.json()

    def reopen(revision):
        page.goto('/#home',wait_until='networkidle')
        page.evaluate('id=>studioOpen(id)',clip_id)
        page.wait_for_function('cvEditor.activeDraft() && cvEditor.video.readyState>=2')
        ui['saved'](page,revision)

    def check_fields(before,after):
        changes = {key:(value,after.get(key)) for key,value in before.items()
                   if key!='captions' and value!=after.get(key)}
        assert not changes,changes

    clip, = api.get('/api/state').json()['clips']
    original = save(clip,preset='original',layout='fit')
    first,second = original['captions']
    manual = dict(first,manual=True,speaker='Door',wordsPerGroup=3)
    manual['words'][0]['emphasis']=True
    manual['words'][1]['breakBefore']=True
    edit = save(original,preset='context',layout='fit',captions=[manual,second],
                titleMode='on',hook='My saved headline',titleStyle='vault',titleManualPosition=True,
                titleX=495,titleY=322,titleManualBreak=8,titleStart=.2,titleEnd=2.1,
                sourceAudio=dict(volume=.62,fadeIn=.02,fadeOut=.1),
                layers=[dict(id='text-1',kind='text',at=.5,duration=1.1,text='Manual label',x=.3,y=.4),
                        dict(id='style-2',kind='effect',at=2,duration=.5,style='dim')],
                cropX=.23,gameFocus=.71,gameZoom=1.3,speed=1.25,outputSize=720,outputFps=25,
                locks=dict(title=True,audio=True,inserts=True,camera=True,gameplay=True,timeline=True,output=True))
    revision = edit['revision']
    before = doc(revision)
    reopen(revision)
    ui['panel'](page)
    page.select_option('#versionChoice',str(original['revision']))
    page.wait_for_selector('#versionPart:enabled')
    ui['select_part'](page,'layout')
    assert page.locator('#versionRestore').is_disabled()
    warning = api.get(versions+'/'+str(original['revision'])+'?element=layout').json()['restriction']
    assert 'titel' in warning and warning in page.locator('#versionPanel').inner_text()
    denied = api.post(versions+'/'+str(original['revision'])+'/restore',data=dict(revision=revision,element='layout'))
    assert denied.status==409 and denied.json()['error']==warning
    assert api.get(versions).json()['revision']==revision

    fresh = dict(start=2.5,end=4.5,text='New words')
    def transcript(route):
        assert route.request.post_data_json['revision']==revision
        route.fulfill(json=dict(captions=[dict(start=.15,end=2.1,text='Do not replace'),fresh],warnings=[]))
    page.route('**'+endpoint+'/transcribe',transcript)
    ui['select_part'](page,'captions')
    page.click('#versionRegenerate')
    ui['saved'](page,revision+1)
    updated = doc(revision+1)
    check_fields(before,updated)
    assert updated['captions']==[manual,fresh],updated['captions']
    for offset,action,expected in [(2,'undo',before),(3,'redo',updated)]:
        page.reload(wait_until='networkidle')
        page.wait_for_function('cvEditor.activeDraft() && cvEditor.video.readyState>=2')
        page.click('#'+action+'Edit')
        ui['saved'](page,revision+offset)
        assert doc(revision+offset)==expected
    page.reload(wait_until='networkidle')
    page.wait_for_function('cvEditor.activeDraft() && cvEditor.video.readyState>=2')
    draft = page.evaluate('cvEditor.activeDraft()')
    for key in ['locks','titleX','titleY','titleManualBreak','captions','speed','sourceAudio','layers','cropX','gameFocus']:
        assert draft[key]==updated[key],key


if __name__=='__main__':
    parent = (fixture['ROOT']/'test-output').resolve()
    out = fixture['OUT']
    assert out.resolve()==parent/fixture['RUN'] and not out.exists()
    runner = fixture['run']
    if os.name=='nt':
        runner.__globals__['FLAGS'] = subprocess.CREATE_NO_WINDOW | subprocess.IDLE_PRIORITY_CLASS
    print('Isolated run',fixture['RUN'],flush=True)
    try:
        runner(exercise,'layout guard, manual cue, transcript refresh, persistent undo and redo')
    finally:
        if out.exists():
            assert out.resolve()==parent/fixture['RUN']
            shutil.rmtree(out)
