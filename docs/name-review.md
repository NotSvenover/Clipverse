# Review a possible name in the caption editor

Open **Ondertiteling** and look above the first cue. **Klopt deze naam?** shows the transcript, suggested spelling, evidence and a timing warning when needed. Use **Luister** to audition the original segment. **Volgende** cycles through other matches without accepting them. **Neem over** makes one undoable edit to the selected occurrence. The sentence, individual words and timing controls remain editable. If nothing is supported by evidence, the card stays hidden. Uncertain speech is a separate **Controleer … woorden** action.

## Evidence and scope

The local [name review module](../lib/name-review.js) reads the currently selected source ID, creator and narrowly delimited phrases from its title. A two-part possessive or a quoted name may supply spelling. A filename, URL or repeated speech-recognition guess is insufficient. A closer phonetic match can justify a suggestion without a confidence warning for seven or more letters. Shorter matches and individual vowel differences require an explicitly flagged word.

The editor supplies an empty glossary. A future caller may pass a list of explicitly entered or verified terms with their source ID. Never derive that approval from imported subtitles or from accepting an unrelated correction.

A locked caption track, manually corrected cue, ambiguous matches, uncertain repetitions, incomplete timing and proposals across a cut or meaningful pause are skipped. The module checks the current evidence and cue again when you click. The in-memory comparison string includes local text and must not go into a URL, log, HTML attribute or analytics. This review is separate from the existing speech aligner which can split a merged token when timed audio also supports the split.

When the word count changes, the replacement divides the existing time span. The two outside endpoints are preserved. A moved word boundary is marked as estimated even when the original token count was retained. Listen again before relying on the highlight. Accepting one name marks the sentence as manually edited.

## Tests

Run `node --test test/name-review.test.js` in an isolated worktree. The Playwright check `test/name-review-e2e.py` opens a local project with a silent synthetic source, injects a synthetic title, tests a metadata change during review and verifies a single correction, undo, autosave, reload and locks. It checks 1440, 390 and 320 px layouts. A silent fixture verifies the seek and stop positions only. It cannot establish that an actual speaker said a name.
