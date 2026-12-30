# Clipverse Studio • operating and verification notes

## Reactions to media in past broadcasts

Choose the automatic streamer preset, story length, mixed stories and speech recognition. The existing screen reaction detector now also runs on ordinary recordings and Twitch archive scans in that mode. A host can spend time looking at a screen before reacting. The detector requires a spoken cue, an associated response, audible playback and supporting screen and camera evidence. It does not infer a subject or an opinion from viewing figures. Muted ranges, interruptions and privacy checks remain active. The edit stays pending review, with the original sound and no generated headline. Verify uncertain words, the screen contents and permission to use the recording before publishing.

The archive pass assigns each response to one overlapping block. At the standard 150 s stride with 90 s overlap, the second block owns responses from second 56 onward on its own clock. This preserves a 55 s lead and gives the preceding block at least 34 s for the ending. Live capture retains its previous history rules. Both the setup and response times follow retained and extended source media. Ambiguous camera geometry keeps the wider view.

On one 150 s local Twitch recording the previous offline pass exported zero clips. The updated pass selected one at 16.05–71.71 s with separately editable camera and screen layers. Some word times still needed review. A second offline run reproduced the automatic live replay byte for byte. It took 56 s end to end under concurrent test load, with 14.5 s between word timing and the layout event, and 22.2 s between the editor and completion events. These are elapsed stage intervals, including work in between. Broader selection quality needs a larger sample.

On a synthetic 540-frame desktop sample, median layout measurement took 4.7 ms compared with 11.0 ms previously. This excludes decoding, speech recognition and export. Run `node --test test/screen-reaction.test.js test/screen-reaction-layout.test.js test/extend-source.test.js test/retained-clock.test.js` to check boundaries, media gaps, camera continuity and clock changes.

## Speech work on repeated audio

The local English Parakeet session retains up to 2 MiB of serialized token predictions for exact Float32 audio views. The shared inference helper also serves the independent face and word alignment caches. A new model or thread configuration starts empty. Validation precedes lookup. Cancellation and decoder errors skip insertion. Relative word timing, segment checks, retries and editorial decisions still run. Live Whisper stays independent.

On two 150 s local windows and a repeat of the first, the three sets of cues (49, 47, 49) matched b3d706f including word times. The exact repeat took 8.5 ms versus 9.01 s for recognition only. The first run took 11.87 s versus 11.40 s and the shifted window took 14.04 s versus 9.23 s under variable load. These single runs show no speedup for new audio. Do not extrapolate to a full VOD. The independent re-export of the first window matched the previous MP4 byte for byte.

Audio level checks now read the original buffer directly. The tone filter can exit at the first mismatch. A local comparison of tone detection, audibility and fallback word timing matched across 320 generated inputs. For 60 repetitions on 24 s of real speech the median total went from 239 ms to 20 ms over three trials. This excludes media decoding and model inference.

## Reuse measurements at the same pixels

The one-frame-per-second adaptive pass can see the same picture in two adjacent live windows. Each YuNet session keeps up to 512 KiB of raw detection results by dimensions and exact BGR content. A hit skips tensor conversion and inference. Motion, lip movement and inset classification still run against the current window. The existing four-fps grid cache remains separate. Switching sessions starts empty.

The byte-bounded cache now stores one serialized value per entry. This preserves typed arrays, explicit undefined values and negative zero. A lookup copies the backing bytes before deserialization to isolate later edits. No persistent media or transcript store was added.

Local comparison with `7bdd135` used 300 frames (384 × 224, two 150-second live windows, two CPU threads) and two measured runs in each configuration. The new route needed 210 model invocations. All 534 detections and motion samples matched. The pass averaged 496 ms versus 661 ms before. This excludes decoding, speech recognition and export. The result depends on exact pixel overlap and should not be extrapolated to a whole broadcast.

Regression checks in `test/inference-cache.test.js` cover changed pixels, dimensions, data views, model instances, eviction, cancellation, failure, empty results and caller mutation. With the optional local switch fixture enabled, 2,083 tests passed with no skips. Before and after this optimization, the complete isolated replay produced byte-identical MP4s, matching cut points, captions and camera layers.

## Live reactions to a shared screen

- Both ordinary and fast live story analysis can keep a solo screen reaction without a laugh or a reply from another speaker. A spoken setup, separate screen evidence, host movement, audio support and a connected response must coincide. Humor-only and non-live jobs do not use this route.
- Fast mixed-story jobs use up to 75 seconds of local lookback before segment rounding. A delayed ending may finish in the next window. Earlier completed responses stay behind the cutoff. The same interruption, privacy, score and duplicate checks apply. No extra network stream is opened.
- A new clip opens without a headline. The editor keeps the webcam and shared screen on separate editable layers when the panel can be measured. A stable portrait following a desktop can replace the desktop in the lower panel. An ambiguous switch keeps the wide view. Review potential desktop text, audio, word timing and the actual speaker before sharing. The reaction boundary does not promise complete coverage of the content being watched.
- Recheck with `node --test --test-isolation=none test/screen-reaction*.test.js test/live-screen-review.test.js`. An isolated 150-second replay on the regular English story route produced one 55.66-second candidate and no duplicate review entry. A second overlapping detector input yielded no extra candidate. The rendered file was 1080 × 1920 at 60 fps with audio. Manual submissions and previous exports are untouched.

## Find the setup from the payoff

In the automatic English story pass, landscape recordings over four minutes also get a transcript-wide search for reversals. It checks for a repeated request with a different outcome, a prediction followed by distinct reveals, a contradicted plan, a confession and reply, a challenged claim or a score correction. The order and subject must match. These are language patterns, not visual recognition or proof of viewer interest. A purely visual joke can still be missed.

Run **Mijn clips → Bronvideo’s → Zoek extra momenten** for an existing complete analysis. POST `/api/sources/:id/analyze` with `{"extraStories":true}` reuses the saved transcript and original analysis settings. It checks file identity, complete checkpoints and active jobs. It cannot search a missing source or reconstruct discarded footage. It skips existing and trashed clips, creates a new local job and leaves storage cleanup and publication alone. Historical transcripts lack the original per-second inset map. Check screen composition on archive results.

The playback duration, overlap checks and word alignment follow the selected parts. A different story may exist in the gap between a setup and its payoff. Review the saved cuts for speaker identity, context and pronunciation. The selection API includes bounded counts for newly compacted rejection and deferral reasons. These count proposals, including variants. Previous logs cannot recover already discarded reasons.

For these new drafts only, the local English word aligner checks gaps between two nearby cues for short missing responses. It uses character evidence from the same audio window, requires a complete response with confident letters and retains the original timestamps on either side. An ambiguous sound, a cut, a manual edit or a sentence without a clear boundary leaves the gap alone. This is a limited set of short phrases. It does not repair arbitrary dropped speech.

Run `node --test test/reveal-stories.test.js test/extra-stories-ui.test.js test/selection-trace.test.js`. For an integration check, replay a completed transcript in an isolated data directory, reject a concurrent request, and run again after export. Check no duplicate is created and earlier clip records are unchanged.

## Context before brevity

The offline streamer path uses word-timed context up to 150 seconds on each side of an automatic candidate. It can assemble an English attempt and reveal, calls for help and discovery, a hidden passenger, a premature victory, a last player, a prop demonstration or a two-turn comparison. These are conservative dialogue patterns. They are not visual recognition of every possible game or proof of the speakers' identities. A short question without an answer should rank behind a demonstrated attempt with a reaction. There is no minimum playback time to fill.

The resulting segments keep source times, while the introductory text uses playback time. The editor can move or remove the short setup and the wide reaction shot independently. If evidence, timing or safe layout is missing, the existing story or continuous edit remains available. A finished automatic clip can be remounted with **Maak verhaalmontage als kopie**. It can recover the same source's saved analysis blocks without another download. The copy has no parent export, approval or publication state. Repeating the operation on the same revision returns the existing-copy warning.

Name correction requires supporting evidence. The optional reviewedCaptions list on story-copy is for human-reviewed corrections after selection. Each item must match a start and previous text, or supply explicit timed words for a gap. Stale, overlapping or out-of-cut corrections reject the copy. Never train the automatic selector on these corrections as if they were the original speech.

On supported Windows systems a fresh, uncropped 4K AV1 sequence can use hardware decode to an HD working copy. Original media remains unchanged. Eco mode, manual geometry, unsupported tracks and failed verification take the regular render path. Tests cover each story shape, false matches, editable layers, source timing, protected text, revision guards, mode opt-outs and decoder fallback.

This revision keeps the existing desktop launcher, application directory, local service and media library. The service runs on loopback. A running window needs to reload the new client and connect to the updated service before the new interface appears. An upgrade must never start a second recorder.

## Automatic conversation edits

See [Automatic phone conversations](dialogue-editing.md) for the CLAUGH workflow, editable shots, original sound, local archive and verification limits.

## From a detected moment to a reviewed export

1. **Find a reason to watch.** The offline CLAUGH selector checks the words and actions actually included in the proposed cut. A specific claim, correction and consequence, a callback, or a supported visual change with a reaction can justify a higher place in the list. Routine exchanges and unfinished remarks get lower priority. The score floor, source limits, privacy checks and duplicate checks still apply. The explanation is an editorial heuristic. It does not predict watch time.
2. **Restore context.** The story pass may recover a question immediately before a reply or include an adjacent reaction. It checks ordered speech, chapter boundaries, surrounding candidates and protected material. A cut can use only available source footage. The ending pass also checks the last word against sound, the following voice and scene changes.
3. **Choose an edit.** A verified response can receive a short editable zoom. The director keeps the group visible if tightening the shot could hide the action. An unambiguous comparison can use an available illustration. An ambiguous third item cancels the comparison. A configured, cleared music bed may be skipped when it competes with the exchange. A new wide CLAUGH composition can position captions in the clear space below the picture. Manual framing and existing exports keep their positions.
4. **Review the file.** Open a new export in **Mijn clips** and expand **MP4-controle**. The report reuses decoded frame samples and audio measurements. It also checks the subtitle timing file, sample contrast and the cut list against word times. Select a timestamp to jump to the relevant point. Darkness, silence and a held shot can be intentional. Missing evidence is reported separately. Sampling cannot certify every frame, transcribe the audio again or guarantee platform eligibility. Older files get a report on a new export.
5. **Give feedback.** In **Wat vond je ervan?**, rate **Moment**, **Montage** and, when shown, **Titel** separately. Click an active choice again to clear it. A changed export requires reopening the player. A later analysis can skip the same rejected event, try a clean edit or omit the same rejected title. An event must overlap at least 70% of the longer interval on the same original source clock. A broader pattern changes the ranking by one point only after agreement across at least four distinct sources. A single event cannot teach a general aversion to a creator.

Verification covers offline ranking, surrounding dialogue, contextual edits, feedback on retained source clocks, actual encoded test media and checks for missing evidence. The isolated browser tests in `test/editorial-feedback-e2e.py` and `test/find-result-e2e.py` exercise the player, responsive library and stale export handling without publishing.

## Automatic offline selection

**Alle sterke momenten · geen maximum** considers the whole selected video or archive range. The automatic offline route has no target count. A stronger moment elsewhere no longer raises the score floor. Keep the existing absolute quality checks, privacy and interruption checks, timeline overlap and duplicate detection. Explicit top-N choices and the recording limits of live sessions remain separate.

**Automatisch · tot het verhaal af is** follows the supported conversation, challenge, reply or reaction. A connected sequence may exceed 180 seconds. A gap without evidence, a new topic or an unsafe interval can still end a sequence. Leave an unsupported story out. Manual durations, source availability, export destination constraints and hardware safeguards still apply. The selected duration is calculated server-side. The editor can use up to 150 additional seconds of retained context on either side when available.

The analysis worker stages candidates alongside the transcript for each window and ranks them together after the final window. A retry replaces the same block. It can revisit linked dialogue across a window boundary using recorded speech. It cannot infer missing visual evidence, stitch across independent sources, or restore footage already removed by prior retention. A successful checkpoint removes the temporary candidate lists. Existing project backups and completed exports remain independent.

Reproduce coverage and duration validation with `test/offline-selection.test.js`, `test/full-candidate-search.test.js`, `test/long-story-moments.test.js`, `test/offline-audience-story.test.js` and `test/extended-clock.test.js`. An accepted proposal still requires a successful render and quality review.

## First use

1. Open **Start**, select an authorized recording or paste a supported link and choose **Maak clips**. Use **Live volgen** for an ongoing channel. Search earlier broadcasts in **Meer → Opnames zoeken**.
2. Follow the job in **Wachtrij**. Check why a candidate was rejected before lowering selection criteria. A complete story can be shorter or longer than the usual 25–45 seconds. A missing reaction is a reason to recover the source.
3. Review **Mijn clips**. Approve the event separately from its edit. Check the actual beginning, reaction and last sentence. An empty shortlist is possible.
4. Open an edit. Scrub surrounding source footage with **Clip + 30 s**, switch segments or choose the full source. Changes are reversible. Save an explicit version before trying a new structure.
5. Check the render, then **Exporteer MP4**. Use **Uitvoer** to review post text and the local destination. A post suggestion is editable. Copying it does not schedule an upload.

## Control map

| Decision | Inspect or change | What to verify |
|---|---|---|
| Source, creator and timing | Start, Live volgen, Opnames zoeken and Wachtrij | Confirm the intended source, queue state, coverage and gaps. Changing capacity should preserve active captures. |
| Candidate selection | Mijn clips and the queue explanation | Separate story quality from framing or text. Check that the selected source still includes the reaction. |
| Order and duration | Knippen, segment selector, split and trim handles | Check discontinuous cuts on the montage clock. A short visible timeline is a view into a longer recording. |
| Camera and layout | Beeld and the preview | Check gameplay and camera separately. A title above a landscape source should not conceal the first visible subject. |
| Title | Titel, automatic choice, show or hide, words, position and artwork | Confirm that the opening explains the premise and the rest of the scene supports it. [Title editing](title-editor.md) |
| Subtitles | Ondertitels, word timing and playback | With focus enabled only the current timed word turns yellow. A gap stays white. Existing edits retain their saved timing mode. Avoid assigning fake precision to unknown timing. With a stacked camera and gameplay, the automatic CLAUGH position follows the shared edge when it is clear. A visible title on this edge takes priority. Choose Op de grens or In het spel, or drag the text for a manual override. Previously exported files are unchanged. |
| Cutaways, layers and sound | Lagen, Geluid, preview and timeline | Check time range, crop, transform, gain, source ownership and transitions in the rendered file. [Layer controls](editor-layers.md) |
| Resolution, export and copy | Uitvoer, output settings, result check | Confirm the actual MP4 plays with audio. Draft wording remains local to the editor session until explicitly saved elsewhere. [Optional offline review](creative-review.md) |
| Recovery | Version history, undo and redo, refresh and reopen | Confirm the source and edit revision. Restoring an edit cannot recover missing media. Pending jobs must belong to the correct revision. |
| Schedule | Meer → Kalender | A verified desktop copy requires the saved file identity and SHA-256. A project's latest export can differ from a published video. Calendar proposals stay local. |
| Learning | Meer → Resultaten | Use the correct platform, post ID, publication time and observation time. Keep unknown metrics blank. Count only known organic actions after exclusions. |

## Comparing Shorts

Go to **Meer → Resultaten → YouTube Shorts**. Choose **Publicatie koppelen** and enter the actual video link or ID. If the matching render is unavailable, choose **Zonder export**. You can later attach the precise version after reviewing its identity. The same post keeps its history. A loose observation cannot train the edit selector. Older feed-only observations remain in **Archief**.

Use **Vergelijken** to compare videos near 2, 6, 24, 48, 72 or 168 hours after publication. One cumulative observation per video is used at each point. The time tolerance is 10% capped at 3 hours. Rolling analytics reports and public counters have different scopes. Missing comparisons and excluded observations are counted separately.

- **Getoond in Shorts-feed** is an absolute display count. A thumbnail impression is a different metric. [YouTube metric definitions](https://support.google.com/youtube/answer/12942217?co=YOUTUBE._YTVideoType%3Dshorts&hl=en)
- Count and percentage of views attributed to the Shorts feed measure traffic. A positive percentage establishes some attributed traffic. A rounded zero percent does not establish a zero count. Never back-calculate exposure from either.
- Inspect stayed-to-watch and depth only when the sample warrants a comparison. Check the real frame at a repeated drop. Compare matched videos with one intended difference. [YouTube Advanced Mode](https://support.google.com/youtube/answer/9717005?hl=en-GB)
- A change in cadence, topic and opening at the same time cannot identify which one mattered. YouTube prescribes no minimum cadence. [Shorts discovery guidance](https://support.google.com/youtube/answer/11914225?co=YOUTUBE._YTVideoType%3Dshorts&hl=en)

TikTok traffic, notice history, appeals, completion and saves have separate meanings. Check the specific platform message before blaming an opening. A quality check can flag risks and missing evidence but cannot promise distribution. Permissions do not create editorial value by themselves.

## Capture and recovery

Separate watch status, capture, analysis and export. A channel can be watched without an active recording. The target context around a promising moment is roughly 150 seconds on each side when the recording exists. Coverage at startup, at stream end and across outages can be shorter. Keep holes visible. Use the [archive workflow](archive.md) to check for recoverable intervals. A resource budget is a scheduling control, not a hard bandwidth limiter on existing streams.

Before updating an existing installation, take a coherent SQLite backup and preserve adjacent configuration, title assets, locally managed calendar data and original media. Rehearse on an isolated copy without live connections or publishing. Verify active clip identities, source availability, saved versions, trashed state and restart behavior. Fast-forward only after checking the working branch and preserving local work. Leave the existing launcher in place.

## Reproducible checks

Use Node 24 and the locked dependencies. Run `npm test` from a clean checkout with local FFmpeg installed. Separate browser tests require Python Playwright, Microsoft Edge and the project FFmpeg binary. Each creates its own isolated fixture. Never point a test at a user's production database.

- `python test/caption-edit-e2e.py` covers word edits, undo, SQLite reload, preview and render.
- `python test/shorts-reach-e2e.py` covers a zero-view Short, missing exposure, a traffic share, three widths and a second process.
- `python test/post-copy-e2e.py` checks platform-specific suggestions, manual text and isolation from publishing actions.
- `python test/versions-e2e.py`, `python test/comparison-e2e.py`, `python test/live-review-e2e.py` and `python test/montage-e2e.py` exercise separate workflows.

Tests with synthetic sources and controlled failures are repeatable. They do not measure novice comprehension, Internet reliability, platform eligibility, actual audience demand or clip quality on unseen streams.

## Audition local sound alternatives

In **Geluid**, add at least two enabled sound layers with a positive gain and a start inside the cut. In **Luisterproef**, A and B follow the positions of those layers. The file names, offsets and mute indicators distinguish the choices. Select a sound during playback to hear that layer together with the source at its current level and offset. **Alleen bron** silences all additional tracks, including sound from inserts and replays. A muted alternative can be heard temporarily. A disabled layer stays off. Outside a track’s interval the status tells you when it starts or that it has finished.

Use **Terug naar mix** or Escape to return. Leaving Geluid, changing the edit, checking a render, switching clips and exporting end the audition. The selection never changes the saved mix. To keep one choice, mute the unwanted layers in **Lagen** and check the rendered audio.

Run `python test/compare-audio-e2e.py` in the same environment as the version tests. It checks generated tones during A/B playback and in a decoded export, plus narrow screens, a missing file, a time-shifted source, a muted choice, reload and draft write requests.

## Automatic story selection for recordings

See [complete games and follow-up questions](game-stories.md) for screen verification, first-three-second checks, late explanations and the limits of these layouts.

Use the CLAUGH preset with automatic count, story length, speech and mixed stories. English recordings can now qualify through an ordered exchange even without an opening question. For example, a call needs a stated topic, a decision to call, a related question, an answer and a sign-off. Keep the answer in context through the end of the call. A personal story needs evidence of the setback and the changed circumstances. A handmade gift needs a specific appraisal after the reveal.

These candidates enter the existing scene, overlap, speech and privacy checks. No change to the recording budget, live detection, manual edits or previous exports. Repeated greetings before the turn lose their duration bonus. A separate visual change with a response can survive a much higher scoring conversation elsewhere.

For a completed call, check the editable cuts in the story version. The opening can jump from the subject to the decision to call. The automated cut preserves the call through the goodbye. An immediate reaction in the same scene can extend the ending, with a second cut when the speaker repeats an earlier phrase before the reaction. No archival footage or music is selected by this rule. Keep the uncut source and verify what the speakers actually said. Run `node --test test/call-edit.test.js test/story-edit.test.js`.

Check with `node --test test/story-threads.test.js test/episode.test.js test/viewer-check.test.js`. For an offline comparison, replay the saved speech windows against the original clock and include existing candidates only once. Report retained media coverage separately. Missing footage, new transcript boundaries and visual checks can all change the final export count. Review calls for overlapping speech, especially names and stutters. A closed exchange does not verify claims made by the speakers.

## Screen reactions and dialogue in automatic CLAUGH edits

Review the source and the finished cut together. The original Lacy and Ron edit is a reference for the story and layout. Its manual timing is not an expected automatic output.

1. Discovery checks a first listen, a visual reveal or a chat report followed by a specific response. A quiet reaction can qualify. These cues do not authenticate a claim or identify a recording.
2. Story editing can restore a missing question and shorten a detour between a report and a check. It uses the original clock and keeps editable cuts. A conflicting selection, missing context or a privacy flag can prevent a cut.
3. For supported side-camera scenes, inspect the camera, chat and player on both sides of the switch. Check the seam for black gaps. When the crop could hide a second subject or scoreboard, preserve the wider view.
4. Dialogue balance measures quieter turns in eligible automatic edits before the final limiter. Check the export metadata for dialogueBalance. This changes gain on the mixed track and cannot isolate overlapping speakers. Audio locks and disabled normalization opt out.
5. The first caption group may appear in white before speech. Replies wait for their own onset. Only one measured word can be yellow. Check uncertain names and spelling separately. Original transcript rows stay editable.
6. Supported focus moves use matching easing in the editor and export. Reduced motion disables the move. A requested replay can receive a removable 60 ms click when both channels pass the silence check. No music is added by this rule. New replays use a [licensed recording](../assets/sounds/README.md) starting 25 ms into the replay. Saved sound layers keep their old IDs.

Automatic solo framing holds a single crop when all sampled faces fit with margins and remain near the centre. When the presenter moves farther, a small neutral range absorbs tracking noise. Off-centre action can still veto the crop. This affects automatic framing only. Shake already present in the input needs a separate stabilization pass.

Run the screen-context, story-dialogue, story-screen, reaction-panels, dialogue-balance, speech-contract, caption-turns and editorial-polish tests together. On real broadcasts report footage coverage, muted intervals and reviewable exports separately. A green test suite cannot establish that a new clip is worth publishing.

### A rule, the play and the reaction

Offline automatic story selection can keep a conditional question with the matching instruction and the immediate response. A greeting alone makes a poor library label, so for a short verified question in this pattern the library uses the question when the on-screen title is off. Shot drills require an explicit rule, a witnessed attempt and a related consequence. An extended gap needs sound and movement. Keep the screen, require review, and reject chapter breaks or a change of topic. These patterns retain room sound instead of adding a background track.

Reproduce with test/shot-drill.test.js. Two separate ten-minute windows from an English basketball broadcast each recovered one candidate in an isolated run. Still verify the actual shooter, scoreboard, ASR names, shot outcome and timestamps. These detectors do not infer a player's identity or join a later game to an interview.
