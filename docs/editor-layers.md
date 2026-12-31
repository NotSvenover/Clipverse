# Editor layers and sound

## Automatic cutaways

Open **Lagen → Momentbeeld** to move, shorten, hide or remove a silent picture from the same recording. The badge follows the spoken word. **Accent na start** moves the badge relative to the beginning of the layer. **Geen animatie** keeps the card still while the excerpt continues playing. The host's audio keeps playing throughout. A cutaway adds no time to the story.

Automatic editing currently considers English speech in vertical streamer clips from local YouTube videos and Twitch replays. A request to repost something needs a matching discussion and a portrait post visible in the recording. A named animal needs repeated mentions, interaction and a visible animal. A small set of explicit object introductions can also qualify. The editor checks several frames for movement, cropping and room above the speaker. If a credible visual is missing, skip it. The model recognizes an object class and cannot certify identity. Review the match before sharing.

An eligible story can link a goal, a proposed excuse, a later conversation that defeats the excuse and the speaker's final question. That proposal competes with the other moments. There is no requirement to add a cutaway. Source chat takes priority. Keep each subject to one appearance and allow at most two short cutaways per edit. These limits apply to layers only. Live capture, reduced motion, manually locked edits and private material are excluded.

The local model is installed by the normal setup process. To repair only a missing model, run `node scripts/setup-context.js`. The installer verifies the NanoDet file and stores the accompanying license. The [OpenCV model and reference decoder](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet) describe the input normalization and detection outputs. No model or external video is fetched during an edit.

Only a silent crop is saved in `data/context-video/`. A content hash identifies the file. The editor and exporter share the same drawing code. Removing a source handle does not invalidate this layer. Permanent deletion checks saved edits and version history before removing a shared crop. Preview and export remove their temporary frame sequences.

Run `node --test test/context-video.test.js test/record-store.test.js` for selection and storage. Run `python test/context-video-e2e.py` with Playwright for timeline, preview, save, HTTP range and rendered frame checks in an isolated workspace.

The exporter streams decoded frames through one reusable buffer and waits for each composite before accepting another. A Windows host that refuses anonymous pipes can still use the bounded file path. Intermediate PNGs are disposable. A short decode, excess frames or a failed write rejects the render. A stopped job releases the decoder and temporary files.

## Editing

Choose **Lagen** to add text, a replay, local reaction video, sound, effect or transition at the playhead. The replay starts with the preceding piece of the original recording where possible. It covers the image for the selected interval. It does not extend the sequence or move captions. New video inserts and replays are silent by default.

Select a layer on the canvas or timeline to open it. Drag the picture to reposition it or drag its bottom right corner to resize it. Drag its timeline bar to move it. On a focused bar, Left and Right move by one output frame. Hold Shift to move by a quarter second. Delete removes that layer and preserves the source cut. **Start**, **Duur** and **Vanaf bron** provide precise control. The last of these selects a different part of a recording or sound file. Layers can be disabled, reordered, duplicated, removed or replaced independently. The item later in the list is applied later, before titles and subtitles. A transition in the middle of the sequence can dip through black or white. Fades on inserted video affect both its picture and its optional sound.

**Geluid** controls the original recording. A positive offset delays the recording’s combined audio. Voices and game sound already present on a mixed stream move together. Separate sound layers keep their own timing, volume, mute and fades. The transport volume only affects monitoring. Use **Rendercontrole** to judge exact timing, reframing, loudness processing and the final mix.

A local reaction video or extra sound requires a source credit and explicit confirmation of usage rights. The confirmation records the editor’s statement. It does not verify a license. The server resolves IDs from the local library and refuses to encode a missing file. No external URL, filename or filter expression from an editable layer becomes an input. Additional sound files of 0.04–180 seconds use the existing local audio importer. The beat editor retains its one-second minimum for new music uploads.

## Timed text

Choose **Lagen → Tekst → Toevoegen**. Replace “Jouw tekst” and optionally add a small heading. Both lines move together. **Ga naar laag** seeks to the fully legible part of an animated card. To review the entrance, play from just before its start. Drag the selected outline while paused to move the resting anchor. Even at the transparent opening frame the selected card has a handle. A drag during a transition never bakes the temporary rise into its position.

| Animatie | Stored value | Result |
|---|---|---|
| Rustig omhoog | `smooth` | New cards rise 12 units into position, hold still, then fade 8 units upward on a 1080 × 1920 design grid. |
| Alleen vervagen | `fade` | The same opacity curve at a fixed position. |
| Geen | `none` or omitted | Still for the entire interval. Existing projects keep their original layout and timing. |

These settings belong to each text layer. They leave the main title, spoken words, active word colour and audio alone. **Onder de zoekbalk** keeps the complete movement below the portrait TikTok guide, including the 8-unit exit. Overlap checks compare positions only during shared visible time. The guide is an allowance for phone controls, not a guarantee for every player.

The shared finished clock clips the visible interval to the cut before animating. Entry and exit last 300 ms and 240 ms with quintic easing. Under 800 ms the movement and times shrink proportionally. Under 80 ms text stays fully visible for the available frames. Canvas and libass interpolate the same 10 ms keys. One heading and one body line remain two logical preview records regardless of the number of animation keys. The hold needs one ASS event per line.

## Time and storage

- `clip.layers` stores ordered, typed edits. Each has a unique ID, enabled state, start `at` and `duration` in seconds on the finished timeline. Intervals include their start and exclude their end.
- `kind: replay` resolves the original recording even after a temporary sequence has been rendered. `seek` is in that recording's own clock. Expanding a source shifts this value by the newly retained lead-in.
- `kind: insert` and `kind: sound` use the selected library record's clock for `seek`. They retain independent credits and edit settings. Expanding the main recording does not shift these seeks.
- `kind: effect` and `kind: transition` use allowlisted styles. No new media is generated.
- `clip.sourceAudio` contains the optional mix override. Resetting it to null restores the project defaults. Uploaded material, locking choices and per-clip timing stay out of style profiles.
- Source ruler bars map a finished interval through the speed and every selected segment. A gap in the original footage can divide a single bar. Shortening a sequence leaves the original layer definition intact and warns when only part can play.
- To bound simultaneous decoding, the current editor allows 24 layers per clip, with at most eight enabled media layers. Disabled layers and those completely outside the cut do not open media.
- The preview canvas follows the selected aspect ratio, up to 960 pixels on its longest side. Alternate ratios show the whole source image. Picture placement uses the even-pixel grid of the selected output size. Color changes preview during the drag and are saved on release.
- An older automatic cutaway stays attached to its original caption and asset. It can be hidden, moved, shortened or replaced. A companion group shot can be hidden independently. These earlier suggestions require render control to review.

The editor uses one playback loop, including after rapid pause and resume. It checks cuts on every display tick and limits duplicate redraws within an output frame. Source playback and isolated listening keep the source clock. Caption timing after reordering, trimming or changing speed is shared by the preview, title advice and export.

## Local checks

Run the following from the repository root with the project's local FFmpeg installation. Run the two media tests separately because each isolates its own application state.

```powershell
node --test --test-isolation=none test/layers.test.js test/preview-layout.test.js test/extend-source.test.js test/cutaways.test.js test/versions.test.js
node --test test/layers-render.js
node --test test/layers-e2e.js
node --test --test-isolation=none test/context-layer*.test.js test/context-layer-motion-render.js
node --test test/context-video.test.js test/preview-caption-clock.test.js test/claugh-word-captions.test.js
python test/context-video-e2e.py
python test/context-layer-e2e.py
```

The text-layer checks cover old projects, animation geometry, readable holds, adjacent cuts, overlap reporting and a synthetic libass render at 59.94 and 50 fps. The last command requires Python Playwright and Edge. It uses a temporary local fixture and checks the canvas, comparison, rendered MP4, editing, history and two mobile widths.

The rendering check creates synthetic color cards and tones, decodes the MP4, samples frames and measures audio levels. It checks speed changes, cuts, replays, fades, a short effect over a silent source and a resized automatic insert. A landscape export also checks the live canvas geometry and color transform against decoded pixels. The local API test uploads synthetic files into a disposable database, verifies proof/export stream hashes, reopens SQLite, checks historical source retention and restores insert edits independently. Neither test launches the installed desktop application or uses a social platform.

The live canvas uses browser decoders. Unsupported local codecs, fast seeks, background tabs and buffering can affect direct preview. The proof and final MP4 share the same rendering path. Review the rendered result for any timing-critical edit, legacy insert or non-portrait layout.
