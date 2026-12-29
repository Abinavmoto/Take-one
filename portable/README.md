# Portable Blood renderer

Make a short QuickTime or MP4 movie without a screen, GPU, third-party codec process or media framework. This command is independent of the Mac editor and browser timelines. The renderer, graphics, still image codec, H.264 encoder, WAV reader and movie writers are Blood source. A compiled executable still uses the operating system and its standard runtime.

## Run from the repository root

After setup on a Mac, try either orientation.

```sh
studio/target/take-one-render crank.mov
studio/target/take-one-render piston.mov --vertical --seconds 8 --title "FROM ROTATION TO MOTION"
```

To make a slow push into a local machine photo, replace the input paths below with your own. Voice and image are independent options.

```sh
studio/target/take-one-render closeup.mov --image machine.jpg --title "FEED ROLLER" --voice mic.wav --seconds 15
```

Use a short printable ASCII title, up to 30 characters. A PNG or JPEG can have up to 16 megapixels. Center cropping fills the frame. Audio must be a 48 kHz mono or stereo PCM16 WAV. A shorter take is padded with silence. Long or malformed takes are rejected. Each input is limited to 32 MiB. The renderer checks for an existing destination before writing. Use a different path per render.

- The default frame sizes are 640 × 360 and 360 × 640 at 24 fps. Use --hd for 1920 × 1080 or 1080 × 1920 at 30 fps. The default duration is six seconds. Supply 1 to 60 whole seconds.
- MOV contains one JPEG per frame and optionally PCM (256 MiB limit). MP4 contains exact-YUV (default) or optional predictive H.264 and optionally lossless ALAC (512 MiB limit). Both buffer the output in memory and may hit the limit with detailed images; exact H.264 can be much larger than conventional upload codecs.
- To change the animation, edit the drawing function in [mechanism.blood](demo/mechanism.blood) and rebuild. The [software rasterizer](raster/README.md) supports a subset of the editor's drawing commands. The portable binary accepts a still or runs the compiled scene. For project.json, H.264 camera footage, system fonts and full timeline editing, use the editor; the portable command does not ingest video.

## One command for two orientations

```sh
studio/target/take-one-render crank-pair.mov --seconds 6 --both --captions mac/demo.txt
```

This also writes `crank-pair-vertical.mov`. The renderer checks both output names first and finishes the wide file before starting the vertical file. See the [Mac alpha guide](../mac/README.md) for the caption format and installer.

## Native parallel rendering and incremental export

~~~sh
studio/target/take-one-render crank-hd.mp4 --hd --seconds 60 --cache local-frames
studio/target/take-one-render repeat-hd.mp4 --hd --seconds 60 --cache local-frames
studio/target/take-one-render pair.mp4 --hd --seconds 3 --both --voice mic.wav
~~~

No FFmpeg executable or media framework is required by this runtime. MP4 uses the same Blood AVC and ISO implementations as the browser (exact YUV by default, or lossy predictive H.264 with --compressed, with a fresh IDR every second). The compressed reference is reconstructed in Blood and preserves source RGBA separately, with mode-isolated cache keys. The portable native path batches up to four independently encoded one-second GOPs, preserves presentation order, and can reuse untouched groups. MOV batches independent JPEG frames. Use --serial to disable parallel work for comparison. --cache DIR is opt-in: keys bind the geometry, source inputs, effective caption, timing and exact build; stored chunks have SHA-256 integrity checks. Use a dedicated trusted local directory, keep it private when working with private inputs, and clear it yourself when no longer needed; there is no automatic disk eviction. The cache is not an adversarial signature or a substitute for the original project. Cache reads and final assembly still take time.

See [the matched Scar comparison and measured cache speed](bench/README.md). These figures apply to the native portable renderer, not browser timelines, Mac installer releases, camera footage or 3D.

For a smaller native file, use:

~~~sh
studio/target/take-one-render crank-compressed.mp4 --hd --seconds 60 --compressed --cache local-frames
~~~

See the [compression benchmark](bench/compression-results.json). For actual browser timeline export see [experimental native Studio export](../docs/studio/NATIVE.md); this portable demo CLI still does not ingest video or execute the arbitrary workspace timeline.

## Build separately

Use a local Blood 0.0.23 installation with its native compiler toolchain. On Linux or macOS, run these from the repository root.

```sh
export BLOOD="$(command -v blood)"
bash portable/build.sh --test
python3 portable/test_export.py
python3 portable/test_fast.py # optional independent FFmpeg/FFprobe checks
```

The first build fetches Blood's pinned source packages over HTTPS. To build without a download, set BLOOD_SOURCE_ARCHIVE to the absolute path of the corresponding source tarball. See [the pinned version and digest](../scripts/packages.sh). The build places everything under studio/target by default. The optional Python test client verifies JPEG offsets, frame counts and PCM payloads with an empty executable search path. Playback needs a player that supports QuickTime JPEG and PCM.
