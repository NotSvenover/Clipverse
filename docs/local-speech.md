# Offline English dialogue and word review

For a new analysis with English selected, or automatic detection that resolves to English, the studio can decode local dialogue with a duration-aware model. The editor keeps individual word times in the original recording’s coordinates. Existing captions, saved projects and exports are unchanged until the owner requests analysis or edits them. Translation, other languages and capture use their existing paths.

## Optional local install

Use the [NVIDIA Parakeet TDT 0.6B v3 model card](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) and [Ivan Stupakov’s ONNX conversion at the supported revision](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/tree/14bad591109f9512ad41f964d38c55b3c5d4a67e) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The original conversion uses quantized weights. Clipverse imports those files unchanged. Keep both attributions and the licence with any separate model distribution. No speech weights ship in this source tree.

Place these files from that one revision in a local directory. Allow 660,163,211 bytes for the installed copy in addition to the originals.

- `config.json`
- `decoder_joint-model.int8.onnx`
- `encoder-model.int8.onnx`
- `nemo128.onnx`
- `vocab.txt`

Run from the repository root with the desktop app closed.

```powershell
node scripts/setup-parakeet.js "D:\Local models\Parakeet"
```

The example directory is arbitrary. No network request, sign-in or paid key is required for import or inference. The installer checks lengths and the pinned SHA-256 digests in `lib/parakeet-model.js` before promoting a new directory within `data/models`. An incomplete installation is preserved. Re-running verifies an existing complete installation and never overwrites it. To disable the model for the next process, set `CLIPVERSE_PARAKEET=0`. Under `CLIPVERSE_TEST_RUN` it is disabled unless explicitly enabled with `CLIPVERSE_PARAKEET=1`.

## Runtime and recovery

- The application checks presence at startup and loads verified bytes directly into ONNX Runtime on demand. One serial worker uses up to three threads for the encoder, bounded by the user CPU budget and one third of logical processors. Live monitoring, gaming and eco mode keep one thread. The mel transform and token decoder always use one. A change takes effect between speech windows and changes the speech cache key. The worker releases sessions after 90 idle seconds. It requires 3 GiB free to open and 1 GiB to reuse a loaded session.
- The [token and duration method](https://arxiv.org/abs/2304.06795) predicts a text unit and how many acoustic frames to advance. The studio assembles words, avoids highlighting speech gaps and marks timing uncertainty separately from possible misspellings. A second alignment can refine supported word times. It must preserve names, flags, word order and manual timing. A failed refinement keeps the first result.
- If the model cannot open, the studio uses the existing Whisper route with a review notice. The worker backs off for 60 seconds after runtime errors. A cancellation is propagated to the caller. A fallback is never cached as a successful run of the optional model. When the model is absent at startup the normal Whisper route remains available.
- **Ondertiteling** lists uncertain words in playback order. Select a word to hear it with context. Type a correction or choose **Klopt zo**. Undo restores review status. Repeated names, overlapping voices, accents and numerals require listening. A confidence flag is a prompt to check the recording.

The live and archive queues share the local model loader. Each keeps its own model, thread count and queue. Playback timing and spelling remain separate. An estimated first or last word may move up to 520 ms instead of 320 ms only when the independent decoder hears the word and its neighbour in the same positions. Short lines, locked text and cut boundaries keep the conservative rule. A good time match still cannot resolve homophones or a wrong transcription.

## Reproducible checks

```powershell
node --test test/parakeet.test.js test/duration-transcript.test.js test/window-cache.test.js
python test/caption-edit-e2e.py
```

The unit tests use deterministic fixtures. The browser check needs the development browser environment. To validate a new model revision, compare the same source, language and cuts with and without the model. Record misses, false insertions, the share of manually timed spoken words highlighted within 100 ms, and incorrect names in addition to speed. A count of matched foreground words alone cannot measure word error rate. Record CPU load, wall time and memory separately for decoding, optional alignment and export.
