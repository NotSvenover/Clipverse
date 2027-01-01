# Automatic phone conversations in CLAUGH

## From import to review

1. Choose **Clips maken** and **CLAUGH**. Import a landscape recording or a supported offline VOD with speech. Leave the automatic story selection enabled.
2. Select a result in **Mijn clips**. The first automatic export can use the directed view. Older completed files stay untouched. An eligible source with a new **Verhaalversie** can receive the same treatment.
3. Open **Beeld → Automatische telefoonmontage** to turn the direction on or off. Under **Shots en naam aanpassen** change the label or toggle the phone view, approved archive shots and individual intervals. The controls only appear on a result with an actual plan. Undo and saved versions include those choices.
4. Use **Rendercontrole** or the exported movie for the composed result. The lightweight editor view does not simulate the entire sequence. Review uncertain names and speech, source privacy and permissions before sharing. Nothing is scheduled by this feature.

## Selection and timing

The offline CLAUGH pass takes the original conversation, source transcript and marked interruptions into account. Preserve the subject and explicit answer, including corrections or denials. Prefer an immediate reaction over unrelated material after the call. A bounded second acoustic check can resolve a duplicated partial question on English native timings. It requires both a single decoded phrase and aligned words. It never removes audio. Speech recognition can still mishear names.

The phone pass is limited to complete English calls in 9:16 edits at normal speed. It expects a dial cue, pickup, question, goodbye and a stable visible phone track. A single keyword is insufficient. The visual detector uses a dark camera cutout, screen geometry and temporal continuity at 5 Hz. It is conservative on hidden, low-contrast or unfamiliar displays. Incomplete evidence leaves the ordinary layout in place. Low-latency live capture stays separate.

Follow the phone relative to the assembled edit. Split the picture for a distant phone during the question, emphasize a timed answer when supported, and return to the reaction. Short tracking losses hold the preceding view. Cumulative frame boundaries avoid drift. Reposition the captions at the seam in divided shots. Preserve the main recording's sound. Automatic beds are skipped for calls and dialogue-dependent moments. User audio layers remain editable.

The stored plan uses relative times and local range identifiers. Moving the retained source by a constant offset is safe. Changes to trims, speed, titles, layout or conflicting visual controls can suspend the old direction. A saved clip with a different clock must never silently show a shot from another sentence. A failed automatic direction can fall back to a normal export. Cancellation and storage failures propagate.

## Short exchanges and sound tests

For new CLAUGH clips, use **Achtergrond bij breed beeld** to change the flat dark surround or restore the blurred video. Saved projects without a background choice retain their original surround. A custom layout owns its own background.

Word boundaries can separate a question from a short answer, a repeated call from a realization, and the realization from a reveal. These are editable breaks on the clip copy. The recording and the source transcript stay intact. The optional closing crop uses the existing face samples. It requires a brief timed reply, a single visible face and no significant action outside the crop. A missing sample, a conflicting layout or a failed render leaves the wide view available.

The sound-test case needs an acoustic claim, a request to speak, repeated replies and an explanation in order. When there is one clear request to enter and a complete affirmative reply within the preceding 18 seconds, the edit can include that exchange. The question disappears before the explanation. The editor keeps the source audio. A clear closing statement followed by a pause and a separate topic may shorten the end. Unclear transitions stay intact. This is a narrow English and Dutch rule. It does not generate bespoke illustrations or infer missing dialogue.

Run `node --test test/answer-framing.test.js test/wide-backdrop-editor.test.js test/story-edit.test.js` in the isolated test workspace to reproduce these cases.

## Picking a complete reaction

The offline story pass proposes three additional patterns in English. A challenge finish needs a spoken duration and completion, plus an earlier celebration and a moment of disbelief. A second pattern starts with a time check and follows a quoted audience count through its confirmation and reaction. An alternative guest needs a proposed change, an exit, a return, a surprise and an answer. These are review suggestions. A quoted count never updates channel analytics.

Use the full time range containing the reaction for a Twitch scan. Footage retained outside the selected interval can supply the setup but cannot own another clip's peak. A private segment, interruption or saved overlapping edit can prevent a match. When reviewing an edit, check the original for interruptions that change the meaning, speaker names and numbers. Listen across both sides of each cut. The editor can retain extra lead-in footage where the door opens or a silent reaction begins before the first recognized word.

Run `node --test test/stream-contrasts.test.js` for the recognition, exclusion and ending cases. This checks proposals, not viewer retention or publication eligibility.

## Local archive

The operator may provide a private `approved-dialogue-archive.json` in the active data directory. Keep it out of Git. The supported schema and rejection cases are in `lib/dialogue-archive.js` and `test/dialogue-archive.test.js`. Each approved source consists of a local relative MP4, a digest and byte size, two entities, relationship phrases, one or two reviewed clean ranges with source pixel crops, and optionally an exact question and reply for the second range. Up to 64 sources are accepted. Use only material authorized for this purpose.

The renderer checks paths, integrity, media bounds and dialogue again for each export. Only video enters the composite. Changed or missing files, untrusted or ambiguous matches and unrelated mentions do not supply a cutaway. No network search runs during editing. Approval for silent local review confers no publication rights.

## Reproduction

Run `node --test --test-isolation=none test/*.test.js` in an isolated worktree. Run `test/dialogue-controls-e2e.py` with Playwright and Edge for an offline browser fixture. Exercise a separate test data directory with original source and transcript for the actual media check. Verify original-project immutability, speech continuity, overlays at shot boundaries, the full reaction, duration and audio presence. Compare raw recognition against reviewed timing separately.
