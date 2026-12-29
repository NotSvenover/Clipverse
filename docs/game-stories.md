# Complete games and follow-up questions

The offline CLAUGH story pass looks for an intelligible premise in the first three seconds of playback. It checks the words inside the actual cut, including any leading pause. One voiced question with no answer is insufficient. An earlier high-scoring reaction can compete with a complete story when both use the same timed lines. The full story gets priority over its own excerpt after both pass the quality floor. Unrelated material in omitted intervals stays available. Previously saved clips, protected edits and explicit feedback still apply.

## What makes a candidate

* **Quiz run.** Different prompts lead to a repeated answer or tactic and an observed score. Keep the question that lets the audience play, the intermediate attempts and the reaction. Shorten long breaks between lines with room on both sides. A dark game panel may trigger the generic inset detector. Only this specific candidate can defer that decision to the dedicated visual check.
* **Clock reversal.** The player dismisses the opponent's time, admits a mistake, then still predicts victory. The actual result and response must complete the chain. Retain the exchange through the first complete protest where possible. No narration asserts a winner.
* **Object explanation.** A question, clarification, short answer, follow-up and delayed explanation can be a complete short clip. If speech recognition missed the object, the exchange must point to it, confirm it and explain an action on a single identified item. Only then can a short editable question supply context. Ambiguity, a title veto or a collision suppresses that incomplete opening. No extra title is needed when the object is already named.

## Verification and limits

For automatic English story analyses with mixed stories and speech, use a wide recording or a supported saved Twitch analysis. The game layouts require a 16:9 source. They inspect three grayscale frames per second in each retained interval. Bounded FFmpeg reads keep a long uninterrupted round inside the process output budget. A quiz needs a stable camera, prompt, changing input, feedback and score area. A zoom on the settled counter can extend a fleeting result. A chess sequence needs the board, changing clock, stable camera and a result dialog. A brief transition away from the board can use a tight camera crop if the foreground remains visible. Otherwise the proposal is deferred as `screen_unverified`. Check the status under selection review.

The layouts currently support specific game interfaces and camera positions. Different board skins, mirrored cameras, changing page scales and moving overlays may be declined. Sampling can miss very short overlays or text behind a keyed webcam. It is not OCR. Review the picture, unclear words and guessed timings before sharing. Only the closing full-height chess portrait changes the automatic caption line. A manually chosen caption position wins. The rendered montage and the editor use the same cue placement with their respective shot clocks.

Chess framing uses a small head sample for presence and a wider region for playback. The closing portrait is checked separately when the board disappears. Never widen into an unverified desktop. A camera crop cannot restore parts of the face that the broadcast itself omitted.

When referencing an existing edit, go back to the original recording and verify a different viewer takeaway against it. A useful example is explaining which escape squares a second rook controls, using a diagram of the actual position. A new crop, subtitle track or title does not establish such an explanation. The TikTok review remains separate from the edit and cannot guarantee distribution.

In export review, open **Bron en montage** to copy Twitch timestamps. The links use the verified archive file's origin plus the exported source cuts in playback order. They are omitted for missing or stale archive mappings, derived copies and privacy review. They identify the underlying source only. They neither certify the editor's contribution nor check whether Twitch still hosts the recording.

## Reproducible checks

Run `node --test test/game-stories.test.js test/quiz-run.test.js test/clock-reversal.test.js test/clock-panels.test.js test/quiz-panels.test.js`. The inputs are synthetic. For a real comparison, use copies of a saved recording and its analysis in a separate test run. Keep the attempted and approved edits distinct. Review the first three seconds, every cut, score visibility, the spoken ending and the transition away from the game. Compare duration and audio presence with the planned edit. Do not treat a successful render as evidence of viewer retention.
