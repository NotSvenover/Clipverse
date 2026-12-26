# Review a rendered clip before sharing

Play the actual export in the review dialog. Choose TikTok, YouTube Shorts or Instagram Reels and inspect the first few seconds, the payoff, the ending and any flagged intervals. Check the source, permissions and original contribution. Repeated source time is measured as the union of intervals so playing a segment twice does not create two distinct events. Automated flags are prompts for human inspection. No local review can guarantee recommendation eligibility.

## Keep disclosure decisions separate

Open **AI-muziek en label**. Three independent questions begin at **Nog onbekend**. Record whether the render contains generated music, whether realistic media was otherwise generated or altered, and whether you intend to use the destination’s disclosure. Marking this item **Gecontroleerd** requires explicit answers. You may save uncertainty as an open issue.

Read the applicable upload prompt and follow the current guidance for [TikTok](https://www.tiktok.com/support/faq_detail?id=7636670084747893268), [YouTube](https://support.google.com/youtube/answer/14328491) or [Instagram](https://help.instagram.com/761121959519495/). Review permissions to use the music separately. A title, subtitles or an edit on the timeline do not establish the origin of the rendered media.

A saved answer belongs to this file, revision and destination. The YouTube draft choice is only a comparison and may differ. Reels supports local review only. No upload, schedule, label or account setting changes when you save a review.

## Integrity and QA

The local server checks file identity, length and timestamps on playback requests. Saving a review also reads the MP4 to verify its SHA-256 digest and checks the file for concurrent changes. Reopen the review if the MP4 changed. Prior records can still be inspected as history. This does not certify anything about copies outside the studio.

Run `node --test test/preflight.test.js` in the isolated test tree. `test/disclosure-e2e.py` exercises the editor on a real local render, narrow screens, three independent sets of answers, reopening and file replacement. It uses the same isolated fixture as the caption editor tests.
