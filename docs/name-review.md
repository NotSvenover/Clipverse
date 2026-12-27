# Review a possible name in the caption editor

Open **Ondertiteling** and look above the first cue. **Klopt deze naam?** shows the transcript, suggested spelling, evidence and a timing warning when needed. Use **Luister** to audition the original segment. **Volgende** cycles through other matches without accepting them. **Neem over** makes one undoable edit to the selected occurrence. The sentence, individual words and timing controls remain editable. If nothing is supported by evidence, the card stays hidden. Uncertain speech is a separate **Controleer … woorden** action.

## Evidence and scope

The local [name review module](../lib/name-review.js) reads the currently selected source ID, creator and narrowly delimited phrases from its title. A two-part possessive or a quoted name may supply spelling. A filename, URL or repeated speech-recognition guess is insufficient. A closer phonetic match can justify a suggestion without a confidence warning for seven or more letters. Shorter matches and individual vowel differences require an explicitly flagged word.

### Your own spellings

Open **Eigen namen** above the cues, or expand **Woorden aanpassen** and choose **Eigen naam** beside a particular word. The latter pre-fills the word so you can type the intended spelling in **Juiste naam**. Check **Herkend als** before saving. If you enter an alternate reading, the same review card will look for that exact, case-sensitive text with its outer punctuation preserved. This also supports short names and names containing digits. Leave the alternate reading empty to use the conservative sound comparison described above. A name with fewer than five letters after normalization needs an explicit alternate reading to produce a suggestion.

**Naam bewaren**, **Wijzig** and **Verwijder** affect only this list. The editor never adds a term just because you edited a word or accepted a suggestion. The list stores up to 128 names per recording. A name or alternate reading may contain one to three words. Duplicate or conflicting mappings cannot be saved. If the browser rejects a write, your typed value stays in place. A later change in another tab can invalidate a pending suggestion. The editor asks before removing a name or clearing a damaged list.

The list is kept in local browser storage for this installation and source ID. Other clips from the same recording share it in this browser profile. A different browser, profile or local server address has its own storage. Clearing site data removes these entries. Remove unwanted names before discarding the source. No list is sent to the server or included in an export, autosave or editor history. A confirmed text correction becomes part of the clip like any other subtitle edit. Removing a name leaves earlier edits intact. Use the editor's undo or version controls to revert a caption.

### Protections

A locked caption track, manually corrected cue, ambiguous matches, uncertain repetitions, incomplete timing and proposals across a cut or meaningful pause are skipped. The module checks the current evidence and cue again when you click. The in-memory comparison string includes local text and must not go into a URL, log, HTML attribute or analytics. This review is separate from the existing speech aligner which can split a merged token when timed audio also supports the split.

When the word count changes, the replacement divides the existing time span. The two outside endpoints are preserved. A moved word boundary is marked as estimated even when the original token count was retained. Listen again before relying on the highlight. Accepting one name marks the sentence as manually edited.

## A model name split between cues

When speech recognition produces both a marked pair of initials and another reading at the start of the next cue, the card asks **Hoor je hier één naam?** Use **Luister** to check whether the speaker actually said one word. **Voeg samen** takes one explicit, undoable action. It keeps both cues, moves their shared boundary to the end of the second reading and marks only the combined word as estimated. The other words keep their original times. Each later spelling has its own **Neem over** action.

The editor requests evidence only for a possible boundary error or a previously joined name. The read-only clip endpoint ending in `/name-evidence` can use a separate occurrence of the same capitalized neighbour and model in the same source and analysis. **Spraakherkenning** and a source time identify a machine reading. An explicitly supplied glossary pair can also support the check. A competing name for that neighbour blocks the suggestion.

Review requires a matching first and last initial, no pause over 220 ms at the boundary, repeated capitalized variants in the same mounted segment within 30 seconds, and a close spelling among them. This narrowly handles opening and internal vowel errors. It cannot establish the spoken words, settle punctuation elsewhere, or detect every name. A cut, speaker change, private cue, protected edit, ambiguous spelling or loss of corroboration can remove the offer.

The response contains only the matching names, their positions and the clip, source and analysis identifiers. The browser keeps this evidence in memory and checks it against the current edit when listening or accepting. Nothing is added to a source transcript or glossary by accepting a proposal.

## Tests

Run `node --test test/name-review.test.js test/name-model-review.test.js test/name-glossary.test.js` in an isolated worktree. The Playwright checks `test/name-review-e2e.py`, `test/name-model-review-e2e.py` and `test/name-glossary-e2e.py` open isolated local projects with silent synthetic sources. They exercise metadata changes, listening, a two-cue correction, undo, autosave, reload, locks, source isolation, two tabs, storage failure and the evidence endpoint at 1440, 390 and 320 px. A silent fixture verifies the seek and stop positions only. It cannot establish that an actual speaker said a name.
