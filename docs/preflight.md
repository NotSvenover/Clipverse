# Review a rendered clip before sharing

Play the actual export in the review dialog. Choose TikTok, YouTube Shorts or Instagram Reels and inspect the first few seconds, the payoff, the ending and any flagged intervals. Check the source, permissions and original contribution. Repeated source time is measured as the union of intervals so playing a segment twice does not create two distinct events. Automated flags are prompts for human inspection. No local review can guarantee recommendation eligibility.

## Keep disclosure decisions separate

Open **AI-muziek en label**. Three independent questions begin at **Nog onbekend**. Record whether the render contains generated music, whether realistic media was otherwise generated or altered, and whether you intend to use the destination’s disclosure. Marking this item **Gecontroleerd** requires explicit answers. You may save uncertainty as an open issue.

Read the applicable upload prompt and follow the current guidance for [TikTok](https://www.tiktok.com/support/faq_detail?id=7636670084747893268), [YouTube](https://support.google.com/youtube/answer/14328491) or [Instagram](https://help.instagram.com/761121959519495/). Review permissions to use the music separately. A title, subtitles or an edit on the timeline do not establish the origin of the rendered media.

A saved answer belongs to this file, revision and destination. The YouTube draft choice is only a comparison and may differ. Reels supports local review only. No upload, schedule, label or account setting changes when you save a review.

## Integrity and QA

The local server checks file identity, length and timestamps on playback requests. Saving a review also reads the MP4 to verify its SHA-256 digest and checks the file for concurrent changes. Reopen the review if the MP4 changed. Prior records can still be inspected as history. This does not certify anything about copies outside the studio.

Run `node --test test/preflight.test.js` in the isolated test tree. `test/disclosure-e2e.py` exercises the editor on a real local render, narrow screens, three independent sets of answers, reopening and file replacement. It uses the same isolated fixture as the caption editor tests.

## Review a missing explanation

In a multi-piece edit, review can point to an abrupt change from a situation to a first-person response. Open the timestamp to listen from two seconds before the cut. For a useful result, keep the full timed English or Dutch transcript with the original source. Camera changes, quiet passages and missing context in a single uncut segment still need human review.

The review checks which words were retained anywhere in the edit before it considers a gap. It never restores an omission. A privacy-sensitive omission can generate only a neutral question from the retained setup, response and amount of removed speech. Always keep personal details out of the explanation.

## Compare an excerpt with prior releases

The comparison separates a short excerpt contained in a longer edit from whole-edit similarity. Both use the union of original source intervals. The excerpt test also requires shared dialogue. Replaying a shot cannot inflate duration. Identical colors, font, channel, title or host on their own do not count as repeated content. Different source IDs have no common time axis.

A historical measurement may have an exact platform, video ID and publication minute but lack the upload version. Such a match can surface a possible earlier edit when one project is identified. A missing, conflicting, stale, private or trashed project is excluded. Historical leads contain only public post coordinates and aggregate overlaps. They never become verified export links and cannot attach analytics, approvals or appeals to the current project. Missing evidence stays unknown.

These are local review prompts. A creator still checks the final MP4, new editorial contribution and all platform decisions. See `test/archive-review.test.js`, `test/omitted-context.test.js` and `test/preflight.test.js`.
