"""Small and large screens, real multipart import, short sources and slow completion.

Uses the same isolated local server, Edge and FFmpeg as source-clock-e2e.py.
All media is synthetic. No external API or production installation is needed.
"""
import importlib.util
import os
from pathlib import Path
import subprocess

from playwright.sync_api import sync_playwright


spec = importlib.util.spec_from_file_location('clock_machine', Path(__file__).with_name('source-clock-e2e.py'))
clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clock)


def video(name, length, audio=False):
    ffmpeg = fx.ROOT / 'data/tools/ffmpeg.exe'
    dest = fx.FOLDER / name
    cmd = [str(ffmpeg), '-v', 'error', '-nostdin', '-filter_threads', '1',
           '-f', 'lavfi', '-i', 'color=purple:size=270x480:rate=5']
    if audio:
        cmd.extend(['-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-c:a', 'aac'])
    subprocess.run(cmd + ['-c:v', 'libx264', '-threads', '1', '-t', str(length), str(dest)],
                   check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    return dest


def exercise(page, width, tall, short, slow):
    held, external, errors = [], [], []
    def route(request):
        url = request.request.url
        if not url.startswith(fx.HOST + '/'):
            external.append(url)
            return request.abort()
        if slow and url == fx.HOST + '/api/sources' and request.request.method == 'POST':
            held.append(request)
            return
        return request.continue_()
    page.context.route('**/*', route)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.goto(fx.HOST+'/#home', wait_until='networkidle')
    label = page.locator('#import .uploadLabel')
    field = page.locator('#import input[type="file"]')
    options = page.locator('#intakeOptions > summary')
    def start():
        page.locator('#primaryNav a[href="#home"]').click()
        label.wait_for()
        assert not page.locator('#uploadStatus').inner_text()
        assert not field.is_disabled()
    field.set_input_files(str(tall))
    if slow:
        page.wait_for_function("() => document.querySelector('#import input[type=file]').disabled")
        page.wait_for_function("() => document.querySelector('#uploadStatus').textContent==='Importeren…'")
        assert len(held) == 1
        assert page.evaluate("""() => {
          const status=document.querySelector('#uploadStatus').getBoundingClientRect();
          const control=document.querySelector('#intakeOptions > summary').getBoundingClientRect();
          return status.height>0 && (status.bottom<=control.top || status.top>=control.bottom);
        }""")
        held[0].continue_()
    page.wait_for_selector('#prepare:visible')
    page.wait_for_function("() => document.querySelector('#originVideo').readyState>=2")
    assert page.locator('#originName').get_attribute('title') == page.locator('#originName').text_content()
    assert page.locator('#prepareHint').inner_text().startswith('Deze video heeft geen geluid')
    assert page.locator('#wholeSource').inner_text() == 'Hele video opmaken'
    assert page.evaluate("""() => {
      const r=sel=>document.querySelector(sel).getBoundingClientRect();
      const action=r('#createSet'),head=r('#prepare .heading');
      return head.top>=r('.studioNav').bottom && action.height>=44 && action.bottom<=innerHeight &&
        action.top>head.bottom && document.documentElement.scrollWidth===innerWidth &&
        document.elementFromPoint(action.left+action.width/2,action.top+action.height/2).closest('#createSet')!==null;
    }"""), width
    page.locator('#prepareOptions>summary').click()
    assert page.locator('#prepareOptions').get_attribute('open') is not None
    page.locator('#prepareOptions>summary').click()
    page.locator('#savedSource').click()
    page.wait_for_selector('#projects:visible')
    start()
    options.click()
    assert page.locator('#intakeOptions').get_attribute('open') is not None
    options.click()
    if not slow:
        field.set_input_files(str(short))
        page.wait_for_selector('#prepare:visible')
        assert page.locator('#createSet').is_hidden()
        assert page.locator('#prepareOptions').is_hidden()
        assert page.locator('#directActions button').last.is_visible()
        assert 'korter' in page.locator('#prepareHint').inner_text()
        assert 'ondertitels' in page.locator('#wholeSource').inner_text()
    assert not errors and not external, (errors,external)


def checks(_clip):
    tall = video('Lang ' + 'beeld ' * 14 + '.mp4', 23)
    short = video('Kort.mp4', 5, True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True,
            args=['--disable-gpu','--mute-audio','--disable-background-networking','--renderer-process-limit=1'])
        try:
            for w,h in ((390,844),(1366,768),(320,568),(844,690),(1024,620)):
                page=browser.new_page(viewport=dict(width=w,height=h),is_mobile=w<600,has_touch=w<600,
                                      service_workers='block',locale='nl-NL')
                try:
                    exercise(page,w,tall,short,w==390)
                    print(w,'OK')
                finally:
                    page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    os.environ['CLIPVERSE_OFFLINE']='1'
    fx=clock.fixture_module()
    fx.run_browser=checks
    fx.main()
