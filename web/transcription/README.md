# English transcription

Choose **Transcribe**, select a narration or a video with decoded audio, then choose one clip or all edited clips on its track. Selecting a track transcribes its current in/out ranges and skips gaps. Run automatic pause removal first if desired. Review each timed line, play it back, correct it or clear it to omit it. **Add captions** creates a new text track in one undoable operation. An optional checkbox hides existing overlapping caption tracks. Other tracks are preserved. Choose a caption in the inspector to highlight a phrase and **File → Download subtitles** to save SRT.

## Local processing

The first use offers a **47.01 MB** English pack. Clicking **Download & transcribe** gets two public files. Neither request contains audio. The engine verifies the exact sizes and SHA-256 digests before use. A different release requires updating the pins and retesting. Project audio stays on the device. The studio can cache the pack and Blood module in browser Cache Storage. If storage is unavailable, cleared or evicted, use the files again. The page itself still needs to be open or served locally.

To keep the editing computer disconnected, prepare the following two files on a connected computer. Copy both into a folder. Use **Use local speech files** in the transcription dialog, select the two files together and click **Transcribe locally**. Serve the editor from localhost as described in the main README. Secure contexts are required for the browser APIs.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| [vosk.js](https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js) | 5,804,767 | `29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c` |
| [model.tar.gz](https://fiddle-app.github.io/voice-models/vosk-model-small-en-us-0.15.tar.gz) | 41,206,679 | `3bbf14cdab784964e2a6bf7347627b09ee747ab757c15a004ece788814309ad3` |

- **Blood** compiles the local 48 kHz → 16 kHz decimator and caption grouping kernel to `blood-transcribe.wasm`. A 31-tap symmetric filter reads across one-second processing boundaries, preserving word times. The selected source channel has the most measured energy. Blood groups words by display width, gaps, duration and count.
- **Vosk** provides English recognition and word alignments using WebAssembly. One dedicated worker handles a track. It processes the clips individually in sequence, receiving up to one second of audio per message. Cancellation terminates the worker. The Kaldi/Vosk speech decoder is external C++ compiled to Wasm.
- **JavaScript** coordinates download, cache, worker lifetime and review. It maps source trim offsets and speech times to integer project frames. Word scores below 0.7 flag a cue for review. A score describes the model's confidence and may be incorrect.
- Current scope is English speech, with no speaker identification, translation or automatic punctuation. Short cuts can remove useful word context. Strong accents, industrial noise and specialized vocabulary need human review. Very long recordings can need substantial browser memory. Split a clip containing more than 16,000 recognized words.

## Reproduce checks

Rebuild with Blood 0.0.23 and a wasm32 linker via `web/transcription/build.sh`. Run `node --test web/transcription/check.mjs` for bounds, filter, continuity and timing tests. To run the integration test, place the two files above and [jfk.wav from whisper.cpp](https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav) in a temporary directory outside the repository. Install Python Playwright and Chromium. From the repository root run

```sh
CHROMIUM=/path/to/chromium python web/transcription/verify.py /path/to/fixtures
```

The browser test serves the two pinned files from loopback, so external network transfer time is excluded. Set `ASR_LOCAL=1` to select both files through the dialog instead. It uses the real recognizer and reference waveform. The fixture prepares one silent and one spoken channel, a 15-frame source trim and a 45-frame timeline offset. It checks recognition against a 22-word reference, caption review, an edited line, a single undo snapshot, SRT timing, cancellation and a fully offline two-clip rerun. No model, upstream library or reference recording is checked in.

## Observations on 27 December 2026

Chromium on shared Linux x86-64 recognized the 22 reference words of the 11-second recording with zero word edits after removing punctuation and case. The review showed four cues. The integration test corrected a line, confirmed the single undo snapshot and checked the SRT positions. A single short speech cannot establish accuracy for industrial narration.

The first run against locally mirrored assets took 120.56 seconds from starting transcription to the review. The browser target crashed during that run’s offline retry under load. The implementation now releases the archive URL immediately after loading and uses file-backed Blobs when available. A subsequent test with local files took 77.31 seconds for the same speech. The offline two-clip retry processed 7.6 seconds of audio in 54.58 seconds with no further HTTP requests. It emitted spurious words at cut boundaries, so listen back and avoid cutting through words. These elapsed times include model initialization and depend on the test host’s changing load. No speedup is attributed to the implementation change.

## Browser requirements

The page needs DOM workers, Blob URLs, WebAssembly, the Web Crypto digest API and 48 kHz decoded project audio. The speech pack does not need shared memory or a cross-origin isolation header. A site with its own content security policy must allow the two pack hosts during installation, local Blob workers, local Blob retrieval in the worker, and WebAssembly compilation. Cache Storage is optional. When installing from disk the remote hosts are unnecessary.

Both HTTPS resources returned HTTP 200 with a wildcard CORS header when checked for the published studio origin. The Brotli-compressed engine response had the same verified bytes after browser-style decompression. These are HTTP checks, with no claim that camera access or decoding has been tested on physical Mac hardware.

## Sources and license notices

The independently downloaded [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser) by Ciaran O’Reilly bundles Vosk and Kaldi in a browser worker. The [small US English 0.15 model](https://alphacephei.com/vosk/models) by Alpha Cephei is [repackaged by fiddle-app](https://github.com/fiddle-app/voice-models) in the tar format used by the worker. Both packages declare [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

Take One loads the verified embedded worker, retains its embedded notices and makes the following runtime adaptations in `transcribe-engine.js`: skip its duplicate persistent IDBFS mount and synchronization because the pack is already cached, and remove debug serialization of audio messages. The recognizer and model weights are unchanged. Upstream code and weights are downloaded separately.
