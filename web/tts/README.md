# Local voice-over from a script

Choose **Voice-over from script**, **File → Generate voice-over**, or **Audio → Generate voice-over**. Paste a script or import a UTF-8 text file, pick a voice, then generate. Take One writes a WAV clip on an audio track at the playhead and, unless you clear the checkbox, phrase-timed caption clips that match the spoken audio. Captions stay editable. **File → Download subtitles** saves SRT. Export burns visible caption clips into the MP4.

Speech is synthesized locally with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) through [kokoro-js 1.2.1](https://github.com/hexgrad/kokoro). The studio does not use the Web Speech API for the audio clip, because that output cannot be captured onto a track reliably.

## Local processing

Nothing in this pack loads when the studio starts. The first **Generate voice-over** downloads about **117 MB**:

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| [kokoro.web.js](https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js) | 2,135,146 | `6067712fe4c43cdb36c762f860a5ab8d96ea1d9c8882466438eb9f3d0d20be8f` |
| [ort-wasm-simd-threaded.jsep.mjs](https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.mjs) | 44,484 | `08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9` |
| [ort-wasm-simd-threaded.jsep.wasm](https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.wasm) | 21,596,019 | `c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39` |
| [config.json](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/config.json) | 44 | `df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f` |
| [tokenizer.json](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/tokenizer.json) | 3,497 | `77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34` |
| [tokenizer_config.json](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/tokenizer_config.json) | 113 | `be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20` |
| [model_quantized.onnx](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_quantized.onnx) | 92,361,116 | `fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478` |
| one [voice](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231/voices) `.bin` | 522,240 | listed in `docs/studio/tts-engine.js` |

The engine verifies sizes and SHA-256 digests before use. Files are cached in browser Cache Storage when that is available. The page still needs HTTPS or localhost. Audio and the script stay on the device.

The runtime is the 8-bit `model_quantized.onnx` on single-threaded WASM. That choice works on GitHub Pages without cross-origin isolation. WebGPU is not required.

## Headless use

```js
const {speakScript,captionClipsFromSpeech,voiceoverClip,transcribeClips} = await import('./speech.js')
const spoken = await speakScript('Take One speaks this line. Captions follow each phrase.', {voice:'af_heart'})
```

`speakScript` returns `{wav, pcm, sampleRate, duration, frames, phrases, voice, cached, loadAndSpeakMs}`. Each phrase has `{text,start,end,startFrame,endFrame}` in seconds and 30 fps frames from the start of the generated clip. `transcribeClips(project, clips)` is the matching headless entry for imported audio. Neither function opens a dialog.

The same actions are available on the studio automation API as `window.takeone.speakScript(script)` and `window.takeone.transcribe(clipId)`. Those calls place the resulting clips on the timeline.

## Observations on 28 December 2026

Headless Chrome 157 on shared Linux x86-64 opened the studio with no Kokoro or Vosk requests. First **Generate voice-over** for a three-sentence script took 26.3 seconds, including the pack download and synthesis. A later `window.takeone.speakScript()` call on the cached pack took 19.8 seconds and produced 8.72 seconds of 24 kHz audio. That is slower than realtime on this host. Importing the 11-second JFK WAV and running **Transcribe** took 6.0 seconds and returned the 22 reference words in four editable cues. `window.takeone.transcribe()` on the same clip took 4.7 seconds. Compact 720p export wrote H.264 with AAC-LC stereo at 48 kHz, **File → Download subtitles** wrote the generated phrases as SRT, and the generated or transcribed captions were visible in decoded frames. These times depend on download speed and CPU load.

## Limits

- English voices only. Technical names, numbers and unusual spellings can be mispronounced. Listen before export.
- Caption timing is phrase-level, taken from the generated audio duration of each sentence or split clause. It is not a second recognition pass.
- Scripts longer than 8,000 characters are rejected. Long sentences are split near 220 characters so the model does not truncate them.
- First-use time is dominated by the download. After the pack is cached, a two- or three-sentence script still takes several seconds on a CPU because synthesis is slower than realtime.
- kokoro-js requests Hugging Face `main` URLs. Take One downloads the pinned revision, verifies the bytes, then seeds the library caches with those verified files.

## License notices

kokoro-js and Kokoro-82M declare Apache License 2.0. Transformers.js 3.5.1 is Apache-2.0. ONNX Runtime is MIT. The speech pack also loads phonemizer (Apache-2.0) and eSpeak NG (GPL-3.0) inside `kokoro.web.js`. Models and runtime files are downloaded separately and are not checked in. See [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).
