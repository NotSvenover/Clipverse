# Cross-stream timer stories

After a completed Twitch archive analysis or an extra story pass, Clipverse checks the local archive for a narrated timer milestone. Each of the three recordings can finish last. Processing is local and does not fetch another VOD or publish anything.

The current detector handles a specific English conversation. A storyteller introduces a recollection, quotes the other person and describes a clock hitting an hour. The archive title must identify the other streamer. Two separate phrases on the simultaneous camera establish a shared clock. A distinctive part of the quotation has to occur in an earlier broadcast of that streamer. Uncertain speech, muted ranges, privacy flags, changed source files, conflicting matches, unfinished scans and missing Full HD footage can veto the cut.

The editor reads a dark HH:MM:SS counter on a light background in the upper left. It needs a visible rollover from 59:59 through 00:00 and 00:01, followed shortly by the matching spoken line. It uses the real timer crop on every shot of the event. A jump on that clock represents a cut. It does not assert that a person knew the time.

When available, a question about elapsed time and the reply open the edit. The question must be present on both cameras, and the reply must agree with the duration in the original archive title. After the clock and the answer, the edit can return to the conversation. A longer closing thought requires corroborating speech from the other camera. Estimated words in supporting dialogue still require subtitle review.

The spoken inserts cover verified quiet intervals. Face samples determine framing. Local speech levels determine their gains. Brief audio ramps preserve hard picture cuts. The proof and response are separate editable cuts. The optional impact comes from the approved local sound profile. The source audio and timeline remain editable, and changing the inserts can expose the quiet interval below.

The montage runs in its own queue job and appears in Mijn clips. It can be retried after a failure. The archive-story key prevents the same combination from spawning more jobs. For existing material the local POST /api/sources/:id/archive-stories runs the same discovery step using a source id only. It accepts no cut times or captions from the caller.

Regression check on the three local Lacy and Ron windows. The short form runs 12.67 seconds. The version with the question and reaction runs about 21 seconds at 1080 × 1920, 60 fps. Verify that the quotation retains its attribution, the clock rolls over before the answer, and the final words remain audible. Unsupported clock styles, ordinary uploads and live captures are outside this detector.
