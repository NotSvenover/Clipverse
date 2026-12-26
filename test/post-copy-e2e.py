"""Exercise the same post wording in the editor and server without publishing."""
import runpy
from pathlib import Path


helpers = runpy.run_path(str(Path(__file__).with_name('caption-edit-e2e.py')))
OUT = helpers['OUT']


def copy_check(page, api, clip_id, _):
    traffic = []
    page.on('request', lambda r: traffic.append(r.url) if '/api/publishing/' in r.url else None)
    cues = [dict(start=i + 0.1, end=i + 0.9, text=t) for i, t in enumerate([
        'Take a card!', 'I do not have a deck of cards.', 'You broke your camera?'
    ])]
    patch = dict(revision=2, captions=cues, start=0, end=5,
                 segments=[dict(start=0, end=5)], layout='blur', preset='viral-streamer',
                 hookEnabled=False, titleMode='none')
    res = api.patch('/api/clips/' + clip_id, data=patch)
    assert res.ok, res.text()
    page.goto('/#home', wait_until='networkidle')
    page.wait_for_function('window.cvEditor && state.clips.length===1')
    page.evaluate('id=>studioOpen(id)', clip_id)
    page.wait_for_function('window.cvEditor?.currentClip()?.id && cvEditor.video.readyState>=2')
    page.locator('[data-tool="output"]').click()
    panel = page.locator('#wb-output #copySheet')
    panel.locator('summary').click()
    text = panel.locator('#ideas')
    make = panel.locator('#copyIdeas')
    platform = panel.locator('#copyPlatform')
    make.click()
    assert text.input_value() == 'we’re missing a few things here 😭\n#CardTrick #CLAUGH #fyp', text.input_value()
    variants = panel.locator('#copyVariants button')
    assert variants.count() >= 2
    variants.nth(1).click()
    assert text.input_value().startswith('no cards')
    assert variants.nth(1).get_attribute('aria-pressed') == 'true'
    text.fill('My own take 💀')
    platform.select_option('youtube')
    assert text.input_value() == ''
    make.click()
    assert text.input_value() == 'A card trick without a deck of cards\n\n#CardTrick #Shorts', text.input_value()
    platform.select_option('tiktok')
    assert text.input_value() == 'My own take 💀'
    make.click()
    assert text.input_value() == 'My own take 💀'
    variants.nth(1).click()
    assert text.input_value().startswith('we’re missing')
    variants.first.click()
    assert text.input_value() == 'My own take 💀'
    for width in [1440, 390, 320]:
        page.set_viewport_size(dict(width=width, height=900))
        panel.scroll_into_view_if_needed()
        assert panel.evaluate('(p)=>p.scrollWidth<=p.clientWidth+1'), width
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), width
        panel.screenshot(path=str(OUT / ('options-' + str(width) + '.png')))
    page.evaluate("""() => cvEditor.editDoc(d => {
        d.segments = [{start:0,end:2}];
    })""")
    make.click()
    assert 'missing a few things' not in panel.inner_text()
    assert text.input_value() == 'My own take 💀'
    assert all(url.split('/')[-1] in ('planList', 'planAlerts') for url in traffic), traffic


if __name__ == '__main__':
    helpers['run'](copy_check, 'post options, edits, platforms, contexts, layout and no external action')
