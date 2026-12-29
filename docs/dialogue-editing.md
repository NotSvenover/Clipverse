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

## Local archive

The operator may provide a private `approved-dialogue-archive.json` in the active data directory. Keep it out of Git. The supported schema and rejection cases are in `lib/dialogue-archive.js` and `test/dialogue-archive.test.js`. Each approved source consists of a local relative MP4, a digest and byte size, two entities, relationship phrases, one or two reviewed clean ranges with source pixel crops, and optionally an exact question and reply for the second range. Up to 64 sources are accepted. Use only material authorized for this purpose.

The renderer checks paths, integrity, media bounds and dialogue again for each export. Only video enters the composite. Changed or missing files, untrusted or ambiguous matches and unrelated mentions do not supply a cutaway. No network search runs during editing. Approval for silent local review confers no publication rights.

## Reproduction

Run `node --test --test-isolation=none test/*.test.js` in an isolated worktree. Run `test/dialogue-controls-e2e.py` with Playwright and Edge for an offline browser fixture. Exercise a separate test data directory with original source and transcript for the actual media check. Verify original-project immutability, speech continuity, overlays at shot boundaries, the full reaction, duration and audio presence. Compare raw recognition against reviewed timing separately.
