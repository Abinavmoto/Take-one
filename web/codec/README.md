# Blood AVC for Take One

The worker uses `docs/studio/blood-avc.js` to allocate buffers, schedule
four-second keyframes and collect samples. The freestanding Blood WebAssembly
module does the pixel conversion, prediction and H.264 bitstream writing.
It has no imports. The MP4 writer lives in `web/mux`.

## Format and limits

Supply opaque RGBA8 pixels, top row first. The encoder ignores alpha. Width
and height must each be even, from 2 through 1920. The limit is 2,073,600
pixels and 8,192 padded 16×16 blocks. Both 1920×1080 and 1080×1920 work.
Frame rate is an integer from 1 through 30.

The decoder receives 8-bit, limited-range BT.709 with centred 4:2:0 chroma.
Converting RGB to this format rounds the samples and reduces colour resolution.
Each picture uses one progressive slice, with one reference picture and
no frame reordering. Keyframes use exact horizontal and vertical I16×16
prediction for matching rows or columns and I_PCM for remaining blocks.

There are two Blood encoding modes.

- **Exact** preserves the converted samples. It carries forward identical
  blocks using P-skip and handles remaining blocks as in a keyframe.
- **Balanced** adds lossy transform coding to predicted frames. It compares
  input against the prior source and skips unchanged regions. For changed
  blocks it subtracts the reconstructed reference, applies a separable
  integer 4×4 transform and a 2×2 chroma DC transform, then quantizes at
  QP 22. A zero residual becomes a skip. Otherwise the code writes a
  zero-motion P_16×16 block with context-adaptive variable-length coding
  (CAVLC). The fallback is PCM when the residual would cost at least 384
  bytes. The inverse path retains the reconstructed samples for subsequent
  predictions. That prevents reference drift. The encoder does no spatial
  motion search or deblocking.

The syntax and inverse transforms follow [ITU-T H.264](https://www.itu.int/rec/T-REC-H.264/en),
especially clauses 7, 8.5 and 9.2 and codeword tables 9-4, 9-5 and 9-7
through 9-10. The tables in `src/vlc.blood` pack each code length and
value into a single integer.

Static graphics compress well. In Exact mode camera footage with noise or movement
can cost **94.5 MB per second** at 1080p30, about 5.7 GB for a minute, before
audio and container overhead. Some devices cannot play that rate. The adapter
selects an AVC level from 4.1 through 6.2 using the busiest rolling second.
It does not enforce a target bitrate or simulate a decoder buffer. The
studio's separate Compact option uses the browser encoder when available.
Balanced can also grow large with noisy or rapidly changing footage.

## Build and verify

Run these from the repository root. The checked-in module was built with
Blood 0.0.23, Clang 19 and wasm-ld. Set `BLOOD`, `BLOOD_CC` and
`BLOOD_WASM_LD` to full executable paths if needed. Node 22.7+ can load
the shipped JavaScript modules directly.

```sh
./web/codec/build.sh
node web/codec/check.mjs
node web/codec/bench.mjs
```

The checks cover module imports, invalid dimensions, AVCC sample lengths,
configuration records, reference stream digests, forced keyframes and
automatic cadence. The benchmark times 30 encoded 1080p frames after five
warmup frames per scene. The first measured frame is a keyframe. It excludes
frame generation, compositing, the input copy, audio, MP4 assembly and disk I/O.
Use `web/tests/production.py` for complete browser exports.

Optional independent decoding uses an external FFmpeg decoder and Python
with NumPy only during testing. It compares every decoded sample in 32
frames against a separate reference conversion. Dumping the four synthetic
fixtures uses about 152 MB under the ignored `web/codec/target/` directory.

```sh
DUMP=1 node web/codec/check.mjs
python3 web/codec/decode_check.py
```

## Predictive quality check

`node web/codec/quality.mjs` encodes the same synthetic frames through
both modes. It runs an independent decoder and verifies every balanced
decoded sample against the encoder's reconstructed reference. Includes
padded edges, keyframe resets, skipped frames, gradients and noise.
Pass an optional video path and frame count (2–24) to also test footage.
This test requires FFmpeg and ffprobe exclusively for reading test inputs
and checking outputs. It does all H.264 encoding in Blood.

```sh
node web/codec/quality.mjs
node web/codec/quality.mjs /path/to/input.mp4 12
```

The reference measurements below use the first 12 frames of Take One's
1920×1080 slider–crank master decoded to RGBA, with an initial keyframe.
Numbers include the Annex B headers. Timings on the shared Linux host
include encoding and sample copies and exclude source loading, external
decoding, reference checks, MP4 muxing and rendering.

| Mode | H.264 bytes | Time (ms) | YUV PSNR | Luma PSNR |
| --- | ---: | ---: | ---: | ---: |
| Exact | 16,447,418 | 748 | Reference | Reference |
| Balanced | 4,944,054 | 3,929 | 48.34 dB | 47.76 dB |

The balanced stream was 69.9% smaller here and took more CPU time.
Comparison uses Exact's decoded 4:2:0 samples, so RGB conversion loss
is outside this PSNR measurement. Noise and texture can change these
results considerably. The four synthetic fixtures (128 frames) ranged
from 3.52× to 4.52× smaller. The lowest synthetic YUV PSNR was 44.57 dB.

## Worker interface

Call `await createBloodAVC()` once per export. The input pointer returned
by `avc_init(width, height, fps, mode)` stays valid until reinitialization
or `avc_free()`. Use `'balanced'` for predictive coding. The fourth argument
defaults to `'exact'`, maintaining the original three-argument interface. Copy all pixels into linear memory there before each
`avc_encode(forceIDR)`. A zero pointer or zero sample length indicates
failure. Copy the returned number of bytes at `avc_output()` before the
next frame, and record `avc_key()` for the MP4 sync table. The four-byte
NAL length is included. After the final frame, call `avc_config()` and
read `avc_config_size()` bytes at that address for the MP4 avcC record.
The final rate tier is available only at the end.
