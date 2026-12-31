# Download quality

## Imports

For regular YouTube, Twitch and Kick links, the downloader prioritizes resolution, then frame rate, then bitrate. A provider preference cannot override this order. A separate video and audio pair may outrank a combined file. YouTube public imports keep their HTTPS restriction. TikTok still requires an official download variant. The live recorder retains its adaptive network budget.

On each new link import, compare the eligible source formats with the best complete local copy. Keep the existing file when it matches or exceeds the available resolution and frame rate. A 59.94 fps copy counts as 60 fps. A quality upgrade creates a new source ID and preserves existing edits. Never persist provider media URLs from format inspection.

Probe the file received before starting analysis. A lower resolution or frame rate than advertised requires a choice. This also applies to every YouTube, Twitch or Kick file below 1920 × 1080 in either orientation, even if the best advertised rendition is 720p. The retry button requests fresh metadata. If there is no format list and the cached copy is below Full HD, an explicit retry can fetch the unlabelled rendition again. An equal or worse file does not create another library copy. Accepting a lower copy applies to a single draft job. Existing files remain available for editing.

The planner, direct upload and Postiz check the measured original, visible video inserts, source lineage and export before publication. A larger export cannot repair missing source detail. A provider challenge can still prevent HD access. The optional vidIQ connection supplies one rendition with no quality selector. Verify an authorized original recording separately when the platform only supplies a small preview. A pre-upscaled external file without source history cannot be identified by its dimensions alone.

## Twitch archive

The archive defaults to the highest available supported HLS rendition. Economy search remains an explicit option. For higher bitrates, subdivide analysis intervals where possible while preserving 150 seconds on either side within the available range. Existing per-file limits, network reservations, storage checks, completed coverage and manual edits remain in force. Estimates use 8 Mbit/s for quality and 2 Mbit/s for economy. Actual usage depends on the stream, padding and overlap.

## Regression checks

- Run the Node suite including source-quality.test.js and archive-routes.test.js.
- Run node test/download-quality-e2e.js with the installed Windows wheels. It uses synthetic manifests offline.
- Run node test/acquisition-e2e.js for isolated HTTP, SQLite, file verification and retry checks.
- Run node test/discovery-watermark-dom.js with the path to the local linkedom directory to check download interactions.
