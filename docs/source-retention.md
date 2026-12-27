# Storage after automatic clipping

This applies only to new, complete YouTube videos and Twitch archives acquired by the URL importer. The app records the acquisition identity at import time. A legacy project never becomes disposable when reopened. Uploads, attached files, links without downloads, partial archive scans, live recordings and short reference imports stay outside this flow.

Only a successful automatic analysis can request retention. Import-only jobs leave the video intact. Creating a manual edit keeps the original too. After automatic clipping, related jobs must be complete, every export must match its delivery receipt and no other work or protected edit may need the full source. No clips, interrupted work or uncertain ownership means keep the full recording.

The app merges overlapping intervals with 150 seconds on each side of the edit, bounded by the recording. It extends an interval when needed to preserve extra dependencies or reach an independently decodable keyframe. It copies encoded streams without a quality conversion. The initial implementation accepts MP4 with one unambiguous video track, no embedded captions and at most one audio track. Every packet and timestamp is compared against the input stream copy. The app independently decodes pictures and available audio at the start, middle and end of each interval. Unverified formats and edits, missing timing, insufficient space, changed inputs and intervals without a storage saving leave the full download in place.

Source clips keep their IDs, delivery receipts, revision and export files. New sources have independent IDs and local clocks. Original URLs and absolute offsets remain available. Full-video caches never serve partial files. In the editor, choose **Hele bronstuk met extra tijd** for the saved material. Re-import the original URL if you need more of the recording.

A transaction switches every clip together after a final ownership, export and concurrent-change check. A small recovery record separates that durable change from deleting the verified full download. A restart can finish the release only if all file and record identities still match. Interrupted preparation keeps the original. The temporary browser copy is eligible only when its own creation was recorded. The queue reports the measured bytes released or the reason the full source remains.

## Local verification

Run the Node tests for retained-media, retained-clock and source-retention and the separate command `node test/retention-e2e.js`. This last exercise uses an isolated server, generated video, a simulated chat peak and a local stand-in for the remote download. It checks both URL paths, the delivery, the rejection of a stale edit, source playback, extending the edit and importing the full URL again. It never uses a social account.
