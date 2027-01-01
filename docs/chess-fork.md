# Chess fork review

This Clipverse production script builds a vertical video source from a reviewed 1920 × 1080 recording with Black at the bottom. It covers the specific story of a knight fork followed by a queen check and mate. It does not evaluate chess positions or identify moves automatically.

Run `node scripts/chess-fork.cjs source.mp4 new-file.mp4 review.json` from the repository with the local Windows FFmpeg installation. Use a fresh output name. Keep the original video and plan. Example review for the Jynxzi recording excerpt starting 13,301.266 seconds into the VOD

```json
{"board":[772,772,414,184],"face":[540,418,1380,662],"cuts":[[147.55,149.05],[151.65,154.02],[154.57,165.23],[166.04,167.29],[175.86,177.62],[179.22,180.8]],"turn":159.92,"take":163.31,"escape":166.57,"mate":176.99,"knight":"b6","targets":["d5","d7"],"check":"f7","king":"g7","finish":"h7"}
```

- Board and face are even pixel crops in width, height, left, top order. The framing assumes a square board and a 540 × 418 face camera or an equivalent ratio.
- Times refer to the unedited local excerpt in seconds. Mark the fork, queen check, king escape and mate on the video frames. Supply the fork targets and checking squares from the actual position.
- The timer measures the sum of included intervals up to the checking reply. Its labels are comic commentary from the player's perspective. Never present them as engine scores.
- The new source spans the first cut start through the final cut end, including gaps. Import that intermediate as a vertical source. Use the same cuts in the editor after subtracting the first cut start. Retain the full frame. Place captions at the seam and effects on the finished timeline. The original source audio remains available.
- Board graphics, face distortion and camera movement are rendered into this intermediate. Regenerate it when changing the cut plan or moving these effects. Captions, sound layers and trim points stay separate in Clipverse. The intermediate is not a finished export.

Verify the timer reaches zero at the check and play through the last two moves at full speed. Inspect the final edit on a vertical screen. Test with `node --test test/chess-fork.test.js`.

## Continuous face effect

To replace the timed effect, set `mouthStrength` from 0 to 1 and supply `mouthTrack` as ordered triples of source seconds and x, y pixels in the face crop. Mark the centre between nose and upper lip at each change of direction and on both sides of cuts. The renderer interpolates between those marks and holds the first and last positions outside them. The filter only changes the camera. Omit both fields to retain the original timed effect.
