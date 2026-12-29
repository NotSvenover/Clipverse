# Archive discovery and recovery

## What a quick pass covers

The quick pass checks the strongest viewer-marked sections first. Their
popularity affects search order only. Coverage is the union of the scan
intervals. Report this separately from downloaded footage, which also
contains overlapping handles, and from the broadcast duration. The
20-minute search budget pauses while both local analysis slots are in
use. Cancellation and the outer one-day deadline remain active.

Automatic story selection can retain two neighbouring exchanges when
their only overlap is expendable padding. It looks for the missing setup
or reply in the surrounding transcript and checks quiet visual changes
against the recording. It can also identify a disputed number, a reluctant
rating, a solo versus team comparison or the loss of a hard-earned score.
These are evidence-based patterns with explicit language and layout
limits. A clip count or a particular duration is never guaranteed.

In **Mijn clips**, **Zoek extra momenten** can revisit the saved speech
of a completed Twitch window. The server verifies the original scan,
source identity, every transcript block and the selected audio intervals.
Older windows without inset measurements require a local picture check.
Protected edits and existing cuts retain their reservations. If a clip
overlaps a story you already used, **Vergelijkbaar verhaal al gebruikt**
records that separately from a negative vote.

An eligible multi-part gaming story can use two editable layers when a
stable corner camera and the chessboard or tier list can both be measured.
Subtitles stay on the seam. Existing untouched wide cuts can request
**Facecam apart zetten als kopie** under **Meer opties**. Ambiguous
measurements preserve the wide edit. A measured emphasis or muted replay
requires separate visual evidence and remains optional.

## Workflow

Use **Opnames zoeken** in the existing studio. An explicit Twitch video link or ID pins one recording. The channel picker filters broadcast start dates in Europe/Amsterdam. **Opnames zoeken** reads provider metadata. **Start analyse** starts local processing. A missing or restricted recording offers the existing authorized file picker.

A link timestamp or **Vanaf** without **Tot** marks an event. The requested core is the available part of the 150 seconds on each side. A start and end select a range directly. The saved source extends up to another 150 seconds on each side of the scan core so a detected event near either edge can remain editable. The UI shows an illustrative cost at 2 Mbit/s. Additional signals, actual bitrate and segment rounding can change both bytes and disk usage.

| Mode | Work |
| --- | --- |
| Snel zoeken | Sample both ends and the middle, marked timestamps, overlapping viewer cues, available chapters and story clues from existing transcripts. A short range or explicitly marked time uses the requested core. |
| Hele opname of tijdvak (default) | Partition the requested interval into non-overlapping cores of at most 300 seconds. Decode with overlapping context and use the shared analysis queue. |
| Gemiste stukken herstellen | Reuse valid checkpoints, leave active jobs alone and process remaining gaps. This can start work beyond the samples of an earlier quick search. |

Without a timestamp, explicit interval or sampling request, follow the full available recording. This is coverage of one selected recording. The number of simultaneous transfers is unchanged. For example, a 12-hour recording needs 144 five-minute cores plus any partial final core. The 150-second editing handles on each side are context. They are distinct from the chosen clip duration.

A selected video may be inspected at lower bitrate or in the highest available supported format. Changing the quality affects new downloads only. The existing studio remains responsible for analysis, editing and exports. **Stop ophalen** cancels retrieval. It leaves already started analysis jobs running. Search results open the shared library.

## API and storage

- `POST /api/radar/preview` accepts a single `source`, optional `date`, `from`, `to`, `marks` and `mode`. It returns candidate recordings, ranges and provisional estimates, without creating source records.
- `POST /api/radar` accepts the same fields or the existing `names` array containing up to six channels. Modes are `quick`, `full` and `gaps`. A running search returns 409. An accepted search returns 202. Poll `/api/state` for current retrieval progress.
- `GET /api/radar/coverage` derives per-broadcast coverage from the existing record store. An entry references the exact source, file identity, VOD interval, pipeline version and job. Size and modification time are checked against the recorded source digest metadata. A missing file, obsolete version or changed file stamp invalidates coverage. A quick search remains labelled as sampled.
- The media interval is measured after remux. Recognized speech is the union of timed transcript cues. Sparse visual and candidate assessment intervals require a completed analysis with its audit. Rendered intervals require a current export file. Pending, rejected, failed, missing and stale intervals remain distinct.
- `POST /api/radar/compare` verifies broadcast identity and estimates the VOD position from the UTC capture clock. It compares moving frames, audio envelope and transcript evidence using the shared local matcher. Conflicting, missing or ambiguous spans block copying. `POST /api/radar/copy` requires explicit manual confirmation and unchanged files and revision. It creates a separate draft and shifts source-relative editing data. No existing draft, scheduled file or publication is changed.
- `POST /api/radar/youtube` retains the upload and previous-stream picker. Active tasks and available imports use canonical source URLs. A failed import may resume through the existing job retry endpoint. YouTube and Twitch live selections open the same populated live form.

## Operational boundaries

Helix discovery uses the existing Twitch connection. A direct, publicly accessible video can use the existing extractor if account credentials are absent. An empty provider response cannot distinguish deletion, expiry and access restrictions. Search uses bounded archive and viewer-clip pagination. It checks VOD IDs and start offsets, deduplicates IDs and splits saturated date queries. Popularity affects discovery only. A limited or missing cue feed is shown separately from retrieval failures.

HLS uses same-origin HTTPS segment URLs and the shared network budget. The collector caches shared parts during one run and splits at gaps and discontinuities. Unsupported protected or byte-range playlists stop without attempting to bypass access controls. Signed links stay out of the stored archive records. The next search can resume verified media and jobs. An unfinished individual file may need downloading again. A new search never starts automatically after restart.

At most two archive analyses are admitted together. The underlying scheduler, existing live-capture protections and storage limits still apply. The quick search timeout is 20 minutes. Extended searches have a 24-hour ceiling. Neither duration predicts completion time.

The paired offline 1 Hz visual pass can use the bundled FFmpeg NVIDIA decoder for progressive Twitch H.264 High, SDR BT.709, 1080p at 50–60 fps. A current track probe is required even when opening a saved project. Only sampled frames leave the decoder. Eco mode, gaming mode, active live monitors, a busy decoder and the existing CPU-only overrides disable this path. Failed or incomplete reads retry from clean scratch on the CPU. Speech analysis, edit timing and export settings remain independent of this choice.

For a complete pass, check the exact VOD and range in the coverage response. Validate that review seconds cover the broadcast, pending seconds are zero, both gap lists are empty and the state is complete. Muted passages count toward picture coverage only. Retrieval can finish before the last analyses, and a stopped transfer leaves already admitted work running. Resume the entire interval with the same selection settings and no time marker.

The local suite exercises mocked discovery, interrupted jobs, an eight-second synthetic HLS source, a deterministic audiovisual matching fixture and UI event handlers. It does not establish provider access, human approval, performance on long productions, lip sync, or real creator recall. Use separate held-out media and check each cut before relying on a match.

```powershell
node --test --test-isolation=none test/archive.test.js test/archive-routes.test.js test/archive-ui.test.js test/radar.test.js test/radar3.test.js test/inset-video.test.js
```
