# Review an edit locally

Open **Editor → Uitvoer → Bekijk de montage**. Save the current revision, then play the render as soon as it is ready. Jump to cuts, pauses, transitions or the ending. A flag is a suggestion to watch that moment. It never removes silence or changes an edit. The short phone preview shows illustrative platform overlays. Check the full render for pixel-level QA. Ordinary preview and export work without this optional toolchain.

## Reproduce a review outside the desktop

Use this same check when inspecting an authorized export from a local assistant. From the repository directory, run `node scripts/check-edit.js source.mp4 rendered.mp4 cuts.json output`. Give the CLI distinct local source and render files. It writes a new subdirectory and reports its path. Never point it at a remote URL. Example input for a five-second result:

```json
{"segments":[{"start":1,"end":2},{"start":3,"end":7}],"speed":1,"safeZone":"tiktok"}
```

All times are in seconds in the **source**. Other guide values are `shorts` and `reels`. The start/end pair alone works for a single segment. Check the output file list in result.json. The CLI creates no Studio project and has no publishing step. The caller manages its output directory.

## Local components

Use the pinned Windows toolchain under `%LOCALAPPDATA%\Clipverse\Tools\creative`. No dependency is installed at review time. Review upstream licenses before redistributing any of these tools or generated files.

- [Herk Edit Kit](https://github.com/nateherkai/herk-edit-kit/tree/10511e5af86fc47756ea89803b397422e2d89284) in `herk-edit-kit` writes an offline comparison from the source coverage list. Red means outside the selected source. Repeated and reordered takes remain separate in the sequence.
- [OpenMontage](https://github.com/OpenMontageInc/OpenMontage/tree/cdf36a075870201b164c1d865c00dbf7243c9ac0) in `OpenMontage` provides the scene and pause tools. Keep their original bytes (no CRLF conversion). Its isolated `.venv` uses Python 3.14, scenedetect 0.6.7.1, opencv-python-headless 4.14.0.94 and numpy 2.5.5. Use the local pinned.txt for the full dependency set. Persistent color changes complement the scene detector for padded layouts.
- Under `runtime`, use Node 24.24 x64 as node.exe and the locked local npm tree with [OpenFilm](https://github.com/openfilm/openfilm) 0.5.8, [HyperFrames](https://github.com/heygen-com/hyperframes) 0.10.72 and gsap 3.14.2. OpenFilm holds ordered source trims, speed and markers. Edit all other layers in Clipverse. HyperFrames renders guides on the actual first three seconds with one worker. The original audio is remuxed if present.
- The existing Studio supplies `data/tools/ffmpeg.exe`. The local tools directory supplies `client/node_modules/@ffprobe-installer/win32-x64/ffprobe.exe`. A local Chrome or Edge installation is required. Run `node -p "Boolean(require('./lib/creative-process').locate())"` for a non-rendering installation check. The locator checks explicit paths, three package versions and the three upstream scripts' SHA-256 digests.

## Boundaries and verification

The proxy includes up to three seconds on each side. If the source span with handles exceeds 180 seconds or render timing disagrees, the review reports the limitation and uses the edited proxy alone. There is no silent retiming. Extract the complete ZIP before opening the comparison. The package includes source pixels and sound when comparison is enabled. Keep it private.

A review belongs to one clip revision and a specific source and render. Saving a different revision or replacing a file invalidates access. The service sweeps stale entries at startup and after generation, retaining at most eight current checks, with a 24-hour age limit at cleanup. Cancel via the review panel or queue. Retry from the editor.

Run `node --test test/creative-review.test.js` for timeline and route coverage and `python test/montage-e2e.py` with Playwright, Edge and the installed tools for a real isolated cancellation, retry, responsive preview, media seek and archive check.
