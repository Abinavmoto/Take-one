# English and Tamil transcription

Take One already transcribes an imported audio or video clip into timed caption clips. Recognition runs locally in the browser, including in headless Chrome. The speech pack is not loaded at startup.

Choose **Transcribe**, pick English or தமிழ் (Tamil), then select a narration or video with decoded audio. Choose one clip or all edited clips on its track. The same panel opens from **File → Transcribe to captions** and from **Audio → Transcribe**. In Director, enable **Transcribe** and choose the speech language before building a storyboard. Selecting a track transcribes its current in/out ranges and skips gaps. Run automatic pause removal first if desired. Review each timed line, play it back, correct it or clear it to omit it. **Add captions** creates a new text track in one undoable operation. An optional checkbox hides existing overlapping caption tracks. Other tracks are preserved. Choose a caption in the inspector to highlight a phrase and **File → Download subtitles** to save SRT. Visible caption clips are drawn into the exported MP4.

## Headless use

The review dialog is optional. Headless Chrome can call the same engine:

```js
const {transcribeClips} = await import('./speech.js')
const {cues, words} = await transcribeClips(project, clip, {language:'en'})
```

`transcribeClips` reads the clip audio and calls `recognize()`. `recognize([{clip, buffer}], {language:'en'})` remains available from `transcribe-engine.js` when the caller already has a 48 kHz buffer. Both return timed cues that can be turned into editable caption clips. The existing browser check in `web/transcription/verify.py` launches Chromium headless, drives the Transcribe panel, and also calls `recognize()` directly. Headless studio scripts can also call `window.takeone.transcribe(clipId)`.

A generated script voice-over is documented in [local TTS](../tts/).

For a full interview use the [resumable index](../cuts/INTERVIEWS.md). It reuses one loaded model across independently finalized clips and preserves these same pack pins. The limits below apply to a single recognition call.

## Local processing

English uses a **47.01 MB** pack. Clicking **Download & transcribe** gets two public files. Neither request contains audio. The engine verifies the exact sizes and SHA-256 digests before use. A different release requires updating the pins and retesting. Project audio stays on the device. The studio can cache the pack and Blood module in browser Cache Storage. If storage is unavailable, cleared or evicted, use the files again. The page itself still needs to be open or served locally.

For an offline installation, prepare all files for one language on a connected computer. Copy them into a folder. In **Transcribe**, choose the language, expand **Use local speech files**, select all files together and click **Transcribe locally**. Serve the editor from localhost as described in the main README. Secure contexts are required for the browser APIs.

### English pack

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| [vosk.js](https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js) | 5,804,767 | `29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c` |
| [model.tar.gz](https://fiddle-app.github.io/voice-models/vosk-model-small-en-us-0.15.tar.gz) | 41,206,679 | `3bbf14cdab784964e2a6bf7347627b09ee747ab757c15a004ece788814309ad3` |

### Tamil pack

Tamil uses **148.85 MB** from jsDelivr and Hugging Face. The studio checks all five files before opening the model. A failed or blocked download can be replaced by selecting these files locally.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| [ort.wasm.min.js](https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js) | 48,327 | `65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d` |
| [ort-wasm-simd-threaded.mjs](https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.mjs) | 20,856 | `30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8` |
| [ort-wasm-simd-threaded.wasm](https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm) | 11,210,254 | `71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4` |
| [tokens.txt](https://huggingface.co/csndhanasekar/sherpa-onnx-indicconformer-ta-int8/resolve/a41ba03ed8e489eda5e108cb49099b7c9cf83e8b/tokens.txt) | 3,299 | `61c6ad5e1d4b28ebbd38853209cf169bdc4dcd62cc32d9ec5185f3530371636d` |
| [model.int8.onnx](https://huggingface.co/csndhanasekar/sherpa-onnx-indicconformer-ta-int8/resolve/a41ba03ed8e489eda5e108cb49099b7c9cf83e8b/model.int8.onnx) | 137,563,718 | `dfedd42ca1a143fa0f08808b6b5d8f03d1a86e904d68375b335e39417128c0de` |

## How speech editing works

- Blood compiles the 48 kHz to 16 kHz decimator, Tamil feature extraction, caption grouping and filler cut bounds to `blood-transcribe.wasm`. The channel with the most measured energy supplies the audio. A symmetric 31-tap filter reads across one-second block boundaries. Caption grouping considers line width, pauses, duration and word count.
- The external Vosk decoder runs English inference and word alignment in a WebAssembly worker. The worker processes clips sequentially in one-second audio blocks.
- For Tamil, Blood calculates a 512-point FFT at 10 ms intervals, applies 80 normalized mel filters and standardizes each band. The verified external IndicConformer model runs locally via ONNX Runtime Web in a single-threaded WASM worker. Greedy CTC decoding merges repeated tokens and groups pieces into words. Tamil times are estimates from emitted token positions. Windows end at a quiet point between 13 and 15 seconds when possible. Speech without pauses may still split mid-word. Review those boundaries and technical terms.
- JavaScript handles downloads, cache, workers, mapping to project frames and caption review. Cancellation terminates the worker. Scores below 0.7 flag captions. These scores cannot establish accuracy. There is no speaker identification, translation or automatic punctuation.

### Word timing and reviewable cuts

`recognize([{clip,buffer}],{language:'en'})` returns `{cues,words,fillers,cached}`. Use `'ta'` for Tamil. Each word or proposal has `{start,end,text,score}` in 30 fps project frames. The end frame is exclusive. `clip.off` is the first frame in the supplied 48 kHz buffer, `clip.start` is its project position and `clip.len` specifies the duration. For example, an isolated 60-second window starting five minutes into a source uses `{off:0,start:9000,len:1800}`. Split clips longer than one hour or 16,000 recognized words. The decoded audio itself can use substantial memory.

`await fillerRanges(words,{language:'ta'})` reruns only proposal selection on original, chronologically ordered words. English hesitations such as “um” and “uh” and short Tamil utterances such as “ம்ம்” are candidates. Blood rejects overlaps and durations outside 3 to 30 frames, then leaves a one-frame margin next to touching words. Words scoring below 0.5 are excluded. The function does not change the transcript or timeline. Check each edit against the original audio. Recognizers may omit hesitations and valid words can resemble fillers.

## Reproduce checks

Rebuild with Blood 0.0.23 and a wasm32 linker via `web/transcription/build.sh`. Run `node --test web/transcription/check.mjs` for bounds, filter, continuity and timing tests. To run the integration test, place the two English files above and [jfk.wav from whisper.cpp](https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav) in a temporary directory outside the repository. Install Python Playwright and Chromium. From the repository root run

```sh
CHROMIUM=/path/to/chromium python web/transcription/verify.py /path/to/fixtures
```

The browser test serves the two pinned files from loopback, so external network transfer time is excluded. Set `ASR_LOCAL=1` to select both files through the dialog instead. It uses the real recognizer and reference waveform. The fixture prepares one silent and one spoken channel, a 15-frame source trim and a 45-frame timeline offset. It checks recognition against a 22-word reference, caption review, an edited line, a single undo snapshot, SRT timing, cancellation and a fully offline two-clip rerun. No model, upstream library or reference recording is checked in.

For the Tamil test use the five Tamil files above and `10015420708072669120.wav` from [FLEURS Tamil test audio](https://huggingface.co/datasets/google/fleurs/resolve/main/data/ta_in/audio/test.tar.gz) renamed to `sample.wav`. The reference is in the [test transcript](https://huggingface.co/datasets/google/fleurs/resolve/main/data/ta_in/test.tsv). Run

```sh
ASR_TAMIL=1 CHROMIUM=/path/to/chromium python web/transcription/verify.py /path/to/tamil-fixtures
```

The fixture verifies the input digest and uses local-file selection. Both tests check that words stay inside each clip and that filler proposals preserve the input list.

## Observations on 27 December 2026

Chromium on shared Linux x86-64 recognized the 22 reference words of the 11-second recording with zero word edits after removing punctuation and case. The review showed four cues. The integration test corrected a line, confirmed the single undo snapshot and checked the SRT positions. A single short speech cannot establish accuracy for industrial narration.

An earlier run against locally mirrored assets took 120.56 seconds from starting transcription to the review. The browser target crashed during that run’s offline retry under load. The implementation now releases the archive URL immediately after loading and uses file-backed Blobs when available. A subsequent test with local files took 77.31 seconds for the same speech. The offline two-clip retry processed 7.6 seconds of audio in 54.58 seconds with no further HTTP requests. It emitted spurious words at cut boundaries, so listen back and avoid cutting through words. These elapsed times include model initialization and depend on the test host’s changing load. No speedup is attributed to the implementation change.

The latest panel tests used verified local assets on shared Linux Chromium. Cold time includes validation, installation, model loading, inference and caption review preparation. The offline rerun used two 3.8-second excerpts and included reopening the model.

| Recording | Reference words | Word edits | Cues | Cold time | Offline rerun |
| --- | ---: | ---: | ---: | ---: | ---: |
| English, 11 s | 22 | 0 | 4 | 34.71 s | 32.59 s |
| Tamil FLEURS, 7.8 s | 13 | 3 | 3 | 53.00 s | 23.70 s |

The Tamil edits include the phonetic transcription of “ph”. These single examples cannot predict quality or latency for longer recordings. Both offline runs introduced errors around cuts. Review short excerpts against the original audio.

## Browser requirements

The page needs DOM workers, Blob URLs, WebAssembly, the Web Crypto digest API and 48 kHz decoded project audio. The speech pack does not need shared memory or a cross-origin isolation header. A site with its own content security policy must allow the relevant pack hosts and redirects during installation, local Blob workers, local Blob retrieval in the worker, and WebAssembly compilation. Cache Storage is optional. When installing from disk the remote hosts are unnecessary.

Both English HTTPS resources returned HTTP 200 with a wildcard CORS header when checked for the published studio origin. The Brotli-compressed engine response had the same verified bytes after browser-style decompression. These are HTTP checks, with no claim that camera access or decoding has been tested on physical Mac hardware.

Tamil also requires WebAssembly SIMD and JavaScript BigInt support. Direct network installation needs the jsDelivr and Hugging Face download hosts. If a redirect is blocked, install the five files locally.

## Sources and license notices

The Tamil pack uses [ONNX Runtime Web 1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0/js/web) and the [Tamil int8 IndicConformer CTC export](https://huggingface.co/csndhanasekar/sherpa-onnx-indicconformer-ta-int8/tree/a41ba03ed8e489eda5e108cb49099b7c9cf83e8b) of the [AI4Bharat Tamil model](https://huggingface.co/ai4bharat/indicconformer_stt_ta_hybrid_ctc_rnnt_large). The runtime and model export declare the MIT license. Models and test recordings are downloaded separately. Tamil evaluation uses [Google FLEURS](https://huggingface.co/datasets/google/fleurs), CC BY 4.0.

The independently downloaded [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser) by Ciaran O’Reilly bundles Vosk and Kaldi in a browser worker. The [small US English 0.15 model](https://alphacephei.com/vosk/models) by Alpha Cephei is [repackaged by fiddle-app](https://github.com/fiddle-app/voice-models) in the tar format used by the worker. Both packages declare [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

Take One loads the verified embedded worker, retains its embedded notices and makes the following runtime adaptations in `transcribe-engine.js`: skip its duplicate persistent IDBFS mount and synchronization because the pack is already cached, and remove debug serialization of audio messages. The recognizer and model weights are unchanged. Upstream code and weights are downloaded separately.
