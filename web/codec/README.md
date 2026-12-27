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
The encoder preserves those converted samples exactly. Each picture uses
one progressive slice, with one reference picture and no frame reordering.
Unchanged regions use P-skip. Horizontal and vertical I16×16 predictions
cover matching lines. Other blocks use I_PCM.

This first encoder favours simple decoding and detail over small files.
Static graphics compress well. Detailed camera footage with noise or movement
can cost **94.5 MB per second** at 1080p30, about 5.7 GB for a minute, before
audio and container overhead. Some devices cannot play that rate. The adapter
selects an AVC level from 4.1 through 6.2 using the busiest rolling second.
It does not enforce a target bitrate or simulate a decoder buffer. The
studio's separate Compact option uses the browser encoder when available.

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

## Worker interface

Call `await createBloodAVC()` once per export. The input pointer returned
by `avc_init(width, height, fps)` stays valid until reinitialization or
`avc_free()`. Copy all pixels into linear memory there before each
`avc_encode(forceIDR)`. A zero pointer or zero sample length indicates
failure. Copy the returned number of bytes at `avc_output()` before the
next frame, and record `avc_key()` for the MP4 sync table. The four-byte
NAL length is included. After the final frame, call `avc_config()` and
read `avc_config_size()` bytes at that address for the MP4 avcC record.
The final rate tier is available only at the end.
