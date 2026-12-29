# Experimental native Blood export in Studio

The standalone graphics renderer and the **Studio's native AVC option** are different paths. The latter encodes the full timeline the browser actually composites: imported footage, camera/screen clips, overlays, captions, color and framing, and mixed audio. It does not replace that compositor with the portable slider-crank model or silently omit layers. Browser decoding and compositing remain the same. Do not extrapolate the standalone graphics benchmark to this pipeline.

## Run locally

On a machine with the pinned Blood toolchain, from the repository root:

```sh
BLOOD=/absolute/path/to/blood bash portable/build.sh
python3 scripts/interview.py --studio
```

The launcher looks for the compiled `studio/target/take-one-studio-avc` (or `TAKE_ONE_TARGET`) and checks its protocol. An explicit executable path can be supplied locally via `--native-encoder`. The export menu now offers **Native Blood (experimental) · Exact YUV** and **Native Blood (experimental) · Compressed H.264** when the native helper is available. Compact remains the default. Select any existing output size (360p, 720p or 1080p, 30 fps), AAC-LC or lossless ALAC. Native currently supports sequences up to 60 seconds. Longer sequences keep the existing browser encoders. Native selections never silently switch codec mode on error.

Native transport is a fixed, same-origin loopback protocol, not a general command service. The browser transfers only the composed RGBA groups and final sample-size table, never an original media URL or path. An independent Blood group encoder performs H.264 compression and selects the AVC profile level. The original Blood WASM MP4 mux and existing audio encoding are preserved. The bridge accepts lossless gzip for compatible clients, but the browser uses raw loopback transfer by default because gzip was slower on the measured HD timeline. Neither alters frames. At most two groups of up to 128 MiB input are in flight, native and server inputs are checked, and a disconnected client or timeout interrupts the native helper. No temporary raw media files are written. There is no remote network dependency or FFmpeg runtime.

The local server keeps successful encoded AVC groups in a process-local 64 MiB LRU memory cache. Keys bind decoded RGBA bytes, resolution, count, mode, group ID and encoder build identity. Exact and compressed outputs cannot collide; changed captions invalidate affected groups. No persistent files are stored. The cache is cleared on server exit and older groups may be evicted. Browser composition and hashing are still required. On prior matching groups the browser can send only a 32-byte SHA-256 digest, avoiding re-upload and re-encode; misses send the actual RGBA. An imported source or edit that changes pixels creates a different digest.

The static hosted Studio has no native helper and continues using its existing browser defaults. If native export is not available or stops, choose an existing browser encoder and retry. End-to-end export time is affected by browser composition, decoding, frame copies and local transfer. This option is experimental and is not guaranteed faster than the existing browser path.

Automation:

```js
const movie = await window.takeone.export({
  short: 1080, mode: 'native-compressed', audio: 'alac'
})
console.log(movie.backend, movie.nativeGroups, movie.nativeTransport)
```

Modes `native` (exact) and `native-compressed` are accepted. The response includes the number of native groups and the raw/input-upload byte counts, including cache-hit groups/frames and digest lookups/hits. The gzip counter is retained for protocol compatibility; the browser defaults to raw transport. All ordinary export properties remain available. Native transport rejects unsupported input rather than offering an apparently successful incomplete movie.

## Test

FFmpeg and FFprobe are used only by independent verification, not by the native export runtime:

```sh
CHROMIUM=/absolute/path/to/chromium python3 tests/web/native_export.py
```

The test creates synthetic footage and a local WAV, adds a real caption and color change in the existing editor, exports through the UI and automation, compares exact decoded frame hashes and ALAC PCM to the existing browser exact export, checks compressed image similarity and bytes, and verifies static hosting fallback and rejected cross-origin/malformed compressed requests.

The [measured six-second actual Studio fixture](../../portable/bench/README.md#actual-imported-timeline-studio-export--29-december-2026) confirmed exact decoded video/audio and the cache, but showed that native export is currently slower than browser export end to end. The next performance work must avoid browser frame composition and copying rather than market the encoder timings as editor speed.
