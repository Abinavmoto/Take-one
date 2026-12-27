# Portable Blood renderer

Make a short QuickTime movie without a screen, GPU, third-party codec process or media framework. This command is independent of the Mac editor and its MP4 pipeline. The renderer, graphics, still image codec, WAV reader and MOV writer are Blood source. A compiled executable still uses the operating system and its standard runtime.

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

- The two frame sizes are 640 × 360 and 360 × 640 at 24 fps. The default duration is six seconds. Supply 1 to 60 whole seconds.
- The output contains one JPEG per frame and optionally a PCM track. The encoder buffers the movie in memory. Its 256 MiB ceiling can be reached before 60 seconds with detailed images.
- To change the animation, edit the drawing function in [mechanism.blood](demo/mechanism.blood) and rebuild. The [software rasterizer](raster/README.md) supports a subset of the editor's drawing commands. The portable binary accepts a still or runs the compiled scene. For project.json, H.264 camera footage, system fonts and MP4, use the Mac editor.

## One command for two orientations

```sh
studio/target/take-one-render crank-pair.mov --seconds 6 --both --captions mac/demo.txt
```

This also writes `crank-pair-vertical.mov`. The renderer checks both output names first and finishes the wide file before starting the vertical file. See the [Mac alpha guide](../mac/README.md) for the caption format and installer.

## Build separately

Use a local Blood 0.0.23 installation with its native compiler toolchain. On Linux or macOS, run these from the repository root.

```sh
export BLOOD="$(command -v blood)"
bash portable/build.sh --test
python3 portable/test_export.py
```

The first build fetches Blood's pinned source packages over HTTPS. To build without a download, set BLOOD_SOURCE_ARCHIVE to the absolute path of the corresponding source tarball. See [the pinned version and digest](../scripts/packages.sh). The build places everything under studio/target by default. The optional Python test client verifies JPEG offsets, frame counts and PCM payloads with an empty executable search path. Playback needs a player that supports QuickTime JPEG and PCM.
