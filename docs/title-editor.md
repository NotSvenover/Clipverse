# Title editor

The on-screen title is independent of the clip name and the social caption. The editor offers **Auto**, **Met titel** and **Zonder titel**. Existing projects keep their previous title visibility. Disabling the title manually retains the editable text. Typing a new title selects **Met titel**.

**Titeladvies** previews a recommendation without changing the draft. **Advies gebruiken** applies it. A title lock blocks automatic replacement. The editor ignores late responses if the clip, draft or lock has changed. Applying a suggestion does not edit the transcript, crop, sound or cut.

## Editing

- Click a CLAUGH title in the edited preview to focus its text. Drag the title to move it. Releasing the pointer records one edit. Canceling the drag keeps the original location.
- Under **Opmaak, positie en tijd**, use the numeric controls, choose the second line, edit the outline, font and colors, or adjust the emoji size and position. At most three distinct accent words appear in the CLAUGH title. **CLAUGH-opmaak herstellen** resets presentation and timing while keeping the title text and visibility.
- The default title lasts through the entire edit. Custom start and end times use seconds in the edited output, including cuts and speed. **Hele clip tonen** restores full duration. If a recut excludes the complete title interval, the editor warns about the missing title.
- The advanced controls target the vertical CLAUGH style. Legacy styles retain their original presentation. The font list uses bundled TikTok Sans Black and installed Windows fonts. Use render proof to check availability on a different machine.

## Implementation and limits

The HTTP recommendation and local edit use the same timeline conversion in public/title-controls.js and the same decision function in lib/story-title.js. Source cues and narrative beats are mapped through retained segments. The editor recomputes an unlocked automatic title in the same edit when the cut, transcript or speed changes. Undo restores that edit together with its title.

The current recommendation rules look for supported English dialogue. They cannot establish an unseen visual reveal or predict engagement. Check the first three seconds, midpoint, reveal and final reaction with and without sound.

The preview and ASS export share layout metrics, timing and colors. Side margins use the selected safe zone. The editor flags small type, unsafe placement, missing approved emoji and possible overlap with CLAUGH subtitles. The overlap check estimates text bounds. It cannot recognize faces, scores, baked-in subtitles or platform changes. Inspect the render proof on a phone.

## Automatic emphasis on wide footage

New CLAUGH setup cards can emphasize one or two key words in coral. The main title and short setup cards share the same selection logic. Explicit accent choices and the all-white option take precedence. Price and duration tokens retain their punctuation.

When possible, the last title line straddles the top edge of the visible picture with the first line above it. This requires known picture geometry and clearance from the top controls. Manual placement, split layouts and legacy cards retain their own positioning rules. The speech highlight stays independent of title colors.

## Verification

Run the following command from the project directory with the project's FFmpeg binary installed.

~~~sh
node --test --test-isolation=none test/title-controls.test.js test/story-title.test.js test/scene-hook.test.js test/vault.test.js
~~~

The title-control regression includes six synthetic frames. A blank opening and ending surround four font variants. It checks visibility, accent and base colors, position and containment within the preview bounds. It does not test a real creator's footage or a live upload.
