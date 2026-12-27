"""Cross-session local integration. No accounts, remote posts or real user files."""

import hashlib
import json
import os
import runpy
import subprocess
from pathlib import Path
from time import monotonic, sleep

from playwright.sync_api import sync_playwright

base = runpy.run_path(str(Path(__file__).with_name("caption-edit-e2e.py")))
out = base["OUT"]


def exercise(page, api, clip_id, _words):
    root = out / "api" / "exports"
    route = "/api/clips/" + clip_id
    files = "/api/delivery/" + clip_id
    headers = {"Origin": api.get("/api/state").url.split("/api/")[0]}

    def state():
        return api.get("/api/state", headers={"X-CV-Layout": "compact"}).json()

    def action(name, data, status=200):
        result = api.post(files + "/" + name, headers=headers, data=data)
        assert result.status == status, (name, result.status, result.text())
        return result.json()

    def export(ratio, zone, duration, fps, bitrate):
        clip = state()["clips"][0]
        settings = {
            "revision": clip["revision"],
            "start": 0,
            "end": duration,
            "segments": [{"start": 0, "end": duration}],
            "layout": "fit",
            "safeZone": zone,
            "outputSize": 720,
            "outputRatio": ratio,
            "outputFps": fps,
            "bitrate": bitrate,
            "captions": clip["captions"],
            "hideCaptions": True,
            "normalizeAudio": False,
        }
        edited = api.patch(route, data=settings)
        assert edited.ok, edited.text()
        revision = edited.json()["revision"]
        action("settings", {"revision": revision, "mode": "library", "name": "Episode"})
        result = api.post(route + "/export", data={"revision": revision})
        assert result.status == 202, result.text()
        job_id = result.json()["id"]
        deadline = monotonic() + 60
        while monotonic() < deadline:
            data = state()
            job = next(item for item in data["jobs"] if item["id"] == job_id)
            if job["status"] == "done":
                saved = data["clips"][0]
                video = saved["export"]
                assert video["encoder"] == "libx264" and video["delivery"]["filename"] == "Episode.mp4"
                assert video["revision"] == revision and video["media"]["fps"] == fps
                assert (saved["safeZone"], saved["outputRatio"], saved["bitrate"]) == (zone, ratio, bitrate)
                return job, video
            assert job["status"] in ["running", "queued"], job.get("error")
            sleep(0.25)
        raise AssertionError("The fixture render did not finish in one minute")

    first, a = export("9:16", "tiktok", 4.5, 24, 3)
    current = action("status", first["output"])
    assert current["canRelink"] and (current["internal"] == "verified")
    action("settings", {"revision": a["revision"], "mode": "desktop", "folder": "Daily", "name": "Episode"})
    copied = action("copy", dict(first["output"], receipt=current["receipt"]))
    assert copied["external"] == "verified", copied["external"]
    assert Path(copied["path"]).resolve().is_relative_to((out / "api" / "uploads").resolve())
    assert Path(copied["path"]).read_bytes() == (root / a["file"]).read_bytes()
    proof = {
        "job": first["id"],
        "clip": clip_id,
        "rev": a["revision"],
        "artifact": a["artifact"],
        "file": a["file"],
        "sha": hashlib.sha256((root / a["file"]).read_bytes()).hexdigest(),
    }
    (out / "proof.json").write_text(json.dumps(proof))
    print("Prepared export", proof["rev"], flush=True)


flags = (subprocess.CREATE_NO_WINDOW | subprocess.IDLE_PRIORITY_CLASS) if os.name == "nt" else 0
os.environ["CLIPVERSE_OFFLINE"] = "1"
env = base["run"].__globals__
env["FLAGS"] = flags
# The two platform covers must be distinguishable after a new browser session.
env["fixture"] = lambda api: base["fixture"](api, pattern="testsrc2=s=320x180:r=10:d=6")
assert out.parent == base["ROOT"] / "test-output" and not out.exists()
guard = r"""
const path=require('node:path');
const folder=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN,'api');
if(process.env.CLIPVERSE_CPU_ONLY!=='1'||process.env.CLIPVERSE_OFFLINE!=='1')throw Error('Isolation');

const publish=require('./lib/publish'),wire=publish.register;
const offline=async()=>{throw Error('Remote services disabled')};
publish.register=(app,opts)=>wire(app,{...opts,account:{info:async()=>({required:[],granted:[],approved:false,status:'Offline'})},call:offline,put:offline,canPoll:()=>false});
for(const m of [require('./lib/calendar'),require('./lib/evidence'),require('./lib/delivery')]){
 const register=m.register;
 m.register=(app,opts)=>{
  if(opts.DATA!==path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN,'api')||opts.desktopRoot)
   throw Error('Expected isolated test data');
  register(app,{...opts,desktopRoot:path.join(opts.DATA,'uploads')});
 };
}

"""
env["START"] = (
    env["START"]
    .replace("const {app,db}", guard + "const {app,db}")
    .replace(
        "const server=app.listen",
        r"""
const media=require('./lib/media');
if(media.scratchDirectory()!==path.join(folder,'tmp')||path.relative(path.join(folder,'clipverse.sqlite'),db.prepare('PRAGMA database_list').get().file))throw Error('Isolation failed');
media.configure({threads:()=>1,mode:()=>'eco'});
if(process.env.UI_SCENARIO==='seed'){
 const source=JSON.parse(db.prepare("select body from records where kind='source'").get().body);
 const file=path.join(folder,'uploads','calendar-preview.mp4');
 const io=require('node:fs');
 if(path.relative(path.join(folder,'uploads'),path.dirname(source.file)))throw Error('Source path');
 io.copyFileSync(source.file,file,io.constants.COPYFILE_EXCL);
 if(path.relative(path.join(folder,'uploads'),path.dirname(file)))throw Error('Source path');
 const store=db.prepare('insert into records values(?,?,?)');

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
for(const r of rows.slice(0,2))Object.assign(r,{status:'completed',publicationVerified:true,verifiedAt:'2025-01-03T11:12:00Z',plannedAt:r.at});
Object.assign(rows[1],{postId:'12345678901234567',at:'2025-01-03T11:01:00Z'});
fs.writeFileSync(path.join(folder,'calendar.json'),JSON.stringify({rows,checkedAt}),{flag:'wx'});
const post=evidence.postInfo({platform:'tiktok',video:videoId,publishedAt:at,withoutExport:true,postTitle:'Sprint naar de finish'});
post.snapshots.push(evidence.snapshot({source:'Test',at:'2025-01-03T12:00:00Z',views:8,likes:1,likePeak:2.5},post));
store.run(post.id,'evidence',JSON.stringify(post));
store.run('calendar:tt','calendarEdit',JSON.stringify({id:'calendar:tt',version:2,source:checkedAt,changes:{action:'cancel'}}));

}
const server=app.listen""",
    )
)
print("Private fixture", base["RUN"], flush=True)
base["run"](exercise, "U06 new source and export")


def go(passId, width):
    child = dict(os.environ, CLIPVERSE_TEST_RUN=base["RUN"], CLIPVERSE_CPU_ONLY="1", UI_SCENARIO=passId)
    proc = subprocess.Popen(
        ["node", "-e", env["START"]],
        env=child,
        cwd=base["ROOT"],
        creationflags=flags,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        port = next(line.split()[1] for line in proc.stdout if line.startswith("READY "))
        url = "http://127.0.0.1:" + port
        proof = json.loads((out / "proof.json").read_text())
        calendar_file = out / "api" / "calendar.json"
        digest = lambda: hashlib.sha256(calendar_file.read_bytes()).hexdigest()
        initial = digest()
        with sync_playwright() as pw:
            b = pw.chromium.launch(
                channel="msedge",
                headless=True,
                args=["--disable-background-networking", "--mute-audio", "--disable-gpu"],
            )
            try:
                ctx = b.new_context(
                    base_url=url, viewport={"width": width, "height": 870}, service_workers="block"
                )
                blocked = []
                errors = []

                def guard(r):
                    req = r.request
                    if req.method == "POST" and req.url in (
                        url + "/api/publishing/planList",
                        url + "/api/publishing/preview",
                        url + "/api/publishing/planSave",
                    ):
                        return r.continue_()
                    if req.url == url + "/api/publishing/planAlerts":
                        return r.fulfill(json=[])
                    if (
                        req.method == "POST"
                        and req.url == url + "/api/delivery/" + proof["clip"] + "/status"
                    ):
                        return r.continue_()
                    if req.url.startswith(url + "/") and (
                        req.method in ("GET", "HEAD")
                        or (req.method == "PUT" and req.url == url + "/api/settings" and passId == "seed")
                    ):
                        return r.continue_()
                    blocked.append((req.method, req.url))
                    return r.abort()

                ctx.route("**/*", guard)
                page = ctx.new_page()
                page.set_default_timeout(10000)
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)

                def navigate(view):
                    page.goto("/#" + view, wait_until="networkidle")
                    page.locator("#" + view).wait_for(state="visible")

                def check(key):
                    page.screenshot(path=out / (passId + "-" + key + ".png"), animations="disabled")
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), key
                    assert not blocked and not errors, (blocked, errors)
                    print(passId, width, key, flush=True)

                navigate("settings")
                mode = "#resourceForm [name=mode]"
                budget = "#resourceForm [name=networkMbps]"
                if passId == "seed":
                    page.locator(mode).select_option("eco")
                    page.fill(budget, "17")
                    with page.expect_response(
                        lambda r: r.request.method == "PUT" and r.url == url + "/api/settings"
                    ) as res:
                        page.click("#resourceForm .prefSave button")
                    assert res.value.ok, res.value.text()
                    page.wait_for_function(
                        "document.querySelector('#prefStatus')?.innerText==='Opgeslagen'"
                    )
                page.wait_for_function("document.querySelector('#resourceForm [name=mode]')?.value==='eco'")
                assert page.input_value(budget) == "17"
                for label in ("Overdracht", "Updates", "Computer en internet"):
                    page.locator("#preferencesMenu").get_by_role("button", name=label, exact=True).click()
                assert page.input_value(mode) == "eco" and page.input_value(budget) == "17"
                check("settings")
                navigate("calendar")
                calendar = page.locator("#calendar")
                calendar.locator("[data-past]").click()
                assert calendar.inner_text().count("Publicatie bevestigd") == 2
                for key in ("tt", "ig"):
                    card = calendar.locator(".calCard").filter(
                        has=page.locator('[data-cal-row="' + key + '"]')
                    )
                    assert ("1 min later dan gepland" in card.inner_text()) == (key == "ig")
                    card.locator("[data-cal-row]").click()
                    dialog = page.locator("#calendarEdit")
                    assert dialog.locator("textarea").evaluate("t=>t.readOnly")
                    assert dialog.locator("video").count() == 1, (
                        dialog.inner_text()[:350],
                        errors,
                        blocked,
                    )
                    page.wait_for_function('document.querySelector("#calendarEdit video")?.readyState>=1')
                    v = dialog.locator("video")
                    assert v.get_attribute("src").startswith("/api/calendar/" + key + "/preview?proof=")
                    v.evaluate("v=>{v.currentTime=1}")
                    page.wait_for_function(
                        '()=>{const v=document.querySelector("#calendarEdit video");return !v.seeking && v.currentTime===1 && v.readyState>=2}'
                    )
                    dialog.locator("[data-close]").click()
                check("calendar")
                navigate("insights")
                page.locator("#evPlatforms [value=tiktok]").click()
                page.locator("#evidence button", has_text="Meeste likes").first.click()
                page.wait_for_function('document.querySelector("dialog.evDialog video")?.currentTime===2.5')
                assert (
                    page.locator("dialog.evDialog video")
                    .get_attribute("src")
                    .startswith("/api/calendar/tt/preview?proof=")
                )
                check("insights")
                page.keyboard.press("Escape")
                navigate("queue")
                card = page.locator('[data-task="' + proof["job"] + '"]')
                play = card.locator("[data-play-delivery]")
                assert play.get_attribute("data-artifact") == proof["artifact"]
                assert int(play.get_attribute("data-revision")) == proof["rev"]
                play.click()
                page.wait_for_function('document.querySelector("#cvDelivery video")?.currentTime>0')
                dialog = page.locator("#cvDelivery")
                assert dialog.locator("video").evaluate("v=>[v.videoWidth,v.videoHeight]") == [720, 1280]
                assert " · 0 MB" not in dialog.inner_text()
                assert "Daily" in dialog.inner_text()
                href = dialog.get_by_role("link", name="Download MP4").get_attribute("href")
                response = ctx.request.get(href, headers={"Origin": url})
                assert response.ok
                assert hashlib.sha256(response.body()).hexdigest() == proof["sha"]
                assert "Episode.mp4" in response.headers["content-disposition"]
                check("delivery")
                page.keyboard.press("Escape")
                page.wait_for_function("!!window.openPublication")
                page.evaluate("id=>window.openPublication(id)", proof["clip"])
                planner = page.locator("#publishDialog")
                planner.locator("#planForm").wait_for()
                covers = {}
                for key, fields in [
                    (
                        "YouTube",
                        {
                            "title": "The last card",
                            "description": "Final round",
                            "tags": "cards, finale",
                            "cover": "1.4",
                        },
                    ),
                    (
                        "TikTok",
                        {"caption": "Who took the last card?", "hashtags": "#cards", "cover": "2.2"},
                    ),
                ]:
                    planner.locator("[data-action=pick]").filter(has_text=key).first.click()
                    assert planner.locator(".planCover canvas").count() == 0
                    if passId == "seed" and key == "TikTok":
                        planner.locator("#planForm [name=cover]").fill("99")
                        planner.locator("[data-action=frame]").click()
                        assert planner.locator(".planCover").inner_text() == "Kies een tijd binnen de clip."
                        assert not planner.locator(".planCover canvas").count()
                    for name, expected in fields.items():
                        item = planner.locator('#planForm [name="' + name + '"]')
                        if passId == "seed":
                            item.fill(expected)
                        assert item.input_value() == expected, (name, item.input_value())
                    if passId == "seed":
                        planner.locator("[data-action=save]").click()
                        page.wait_for_function(
                            "document.querySelector('#planNote').innerText==='Concept opgeslagen.'"
                        )
                    page.wait_for_function("document.querySelector('#publishDialog video')?.readyState>=1")
                    planner.locator("[data-action=frame]").click()
                    page.wait_for_function(
                        't=>{const v=document.querySelector("#publishDialog video");return !v.seeking&&Math.abs(v.currentTime-t)<.001}',
                        arg=float(fields["cover"]),
                    )
                    canvas = planner.locator(".planCover canvas")
                    canvas.wait_for()
                    assert (
                        canvas.get_attribute("aria-label")
                        == "Omslag voor " + key + " op " + fields["cover"].replace(".", ",") + " s"
                    )
                    assert canvas.evaluate("(c)=>[c.width,c.height]") == [720, 1280]
                    page.wait_for_function("""()=>{const r=document.querySelector('.planCover canvas').getBoundingClientRect();
                        const d=document.querySelector('#publishDialog').getBoundingClientRect();
                        return r.top>=d.top && r.bottom<=d.bottom && r.left>=d.left && r.right<=d.right}""")
                    covers[key] = hashlib.sha256(
                        canvas.evaluate('c=>c.toDataURL("image/png")').encode()
                    ).hexdigest()
                    if key == "YouTube":
                        with page.expect_download() as downloaded:
                            planner.locator("[data-action=cover]").click()
                        assert downloaded.value.suggested_filename == "clipverse-omslag.jpg"
                        data = downloaded.value.path().read_bytes()
                        assert (
                            len(data) > 1000
                            and data[:2] == bytes((255, 216))
                            and data[-2:] == bytes((255, 217))
                        )
                    print(passId, key, "text and cover", fields["cover"], flush=True)
                assert covers["TikTok"] != covers["YouTube"]
                check("planner")
                assert digest() == initial
                return {
                    "port": port,
                    "calendar": initial,
                    "sha": proof["sha"],
                    "clip": proof["clip"],
                    "width": width,
                    "covers": covers,
                    "mode": page.input_value(mode),
                    "budget": page.input_value(budget),
                    "peak": 2.5,
                }
            finally:
                b.close()
    finally:
        proc.stdin.close()
        proc.wait(timeout=10)
        proc.stdout.close()


before = go("seed", 1366)
after = go("restart", 390)
small = go("small", 320)
for restarted in (after, small):
    assert all(before[k] == restarted[k] for k in before if k not in ("port", "width"))
(out / "summary.json").write_text(json.dumps([before, after, small], indent=2))
print("PASS four surfaces across real process restart and new browser profile", flush=True)
