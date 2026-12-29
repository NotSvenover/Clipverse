"""Use the isolated editor fixture, with actual FFmpeg export and local-only playback."""
import importlib.util
from pathlib import Path
import time

spec = importlib.util.spec_from_file_location('helpers', Path(__file__).with_name('source-clock-e2e.py'))
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)
fixture = helpers.fixture_module()


def exercise(page, clip):
    api = page.context.request
    result = api.post(f"{fixture.HOST}/api/clips/{clip}/export", data={"revision": 1})
    assert result.ok, result.text()
    for _ in range(150):
        state = api.get(fixture.HOST + "/api/state").json()
        job = next(j for j in state["jobs"] if j["id"] == result.json()["id"])
        if job["status"] in ["done", "cancelled", "failed"]:
            break
        time.sleep(.2)
    assert job["status"] == "done", job
    item = fixture.server_clip(page.context, clip)
    inspection = item["export"]["inspection"]
    assert inspection["revision"] == 1
    assert {"low-level", "caption-quiet"} <= {issue["code"] for issue in inspection["issues"]}, inspection
    page.goto(fixture.HOST + "/#library", wait_until="networkidle")
    player = page.locator("#collectionPlayer")
    play = page.locator(f'[data-library-play="{clip}"]:visible').first
    play.click()
    player.locator(".cvInspect summary").click()
    seek = player.locator(".cvInspectionIssue [data-review-seek]").first
    seek.click()
    assert player.is_visible()
    player.locator(".cvInspect summary").click()
    player.locator(".cvOpinions summary").click()
    for key, choice in [("moment", "keep"), ("edit", "reject"), ("title", "reject")]:
        btn = player.locator(f'[data-opinion="{key}"][data-choice="{choice}"]')
        btn.click()
        page.wait_for_selector(f'#collectionPlayer [data-opinion="{key}"][aria-pressed=true]:enabled')
        assert player.is_visible()
    data = fixture.server_clip(page.context, clip)
    opinions = data["editorialFeedback"]
    assert [opinions[k+"Verdict"] for k in ("moment", "edit", "title")] == ["keep", "reject", "rejected"]
    assert data["export"] == item["export"]
    page.screenshot(path=fixture.FOLDER / "rating.png")
    player.locator("[data-library-close]").click()
    page.set_viewport_size({"width": 390, "height": 844})
    play.click()
    player.locator(".cvOpinions summary").click()
    assert player.locator('[data-opinion][aria-pressed=true]').count() == 3
    player.locator('[data-opinion=edit][aria-pressed=true]').click()
    page.wait_for_selector('#collectionPlayer [data-opinion=edit][data-choice=reject][aria-pressed=false]:enabled')
    assert player.locator('[data-opinion][aria-pressed=true]').count() == 2
    assert player.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.screenshot(path=fixture.FOLDER / "rating-mobile.png")
    player.locator(".cvOpinions summary").click()
    player.locator(".cvInspect summary").click()
    assert player.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.screenshot(path=fixture.FOLDER / "check-mobile.png")
    stale = api.post(fixture.HOST + "/api/five/feedback", data={
        "id": clip, "revision": 1, "artifact": "old", "dimension": "title", "verdict": "clear"})
    assert stale.status == 409
    assert fixture.server_clip(page.context, clip)["editorialFeedback"]["titleVerdict"] == "rejected"


if __name__ == "__main__":
    fixture.run_browser = lambda clip: helpers.run_browser(fixture, clip, exercise)
    fixture.main()
