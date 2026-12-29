<h1><img src="docs/assets/wordmark.svg" width="470" alt="Take One"></h1>

**An open-source, local-first video editor for engineering videos, product demos and interview shorts.**

Record screen, camera and voice. Find useful moments in a long recording. Edit, caption, animate a CAD part, and export a wide or vertical MP4 from the same timeline.

[Open Studio](https://abinavmoto.github.io/Take-one/docs/studio/) · [Make shorts](https://abinavmoto.github.io/Take-one/docs/studio/?shorts=1) · [Create with AI](https://abinavmoto.github.io/Take-one/docs/studio/?create=1) · [Record](https://abinavmoto.github.io/Take-one/docs/studio/?record=1) · [Website](https://abinavmoto.github.io/Take-one/)

Built with [Blood](https://blood-lang.org/) compiled to WebAssembly for core rendering, editing and analysis logic, with browser media APIs and local speech models. The ordinary browser workflow needs no account, separate media server, FFmpeg or professional editing software. Optional speech/CAD packs download on first use; online link import and model review are separate, opt-in network features.

## Performance · Blood at the core

**60 seconds of native 1080p graphics in 2.06 seconds** on the matched synthetic scene below. The browser Blood encoder also reaches 815 fps on static synthetic input. Real footage, complex scenes and end-to-end editor exports are different workloads; the measurements below separate them.

### Native Blood vs Scar · matched 60-second 1080p30 graphics render

**2.06 seconds to render a full minute of native graphics.** Same 1,800-frame synthetic bar animation, same CPU-only Linux host, median of three randomized alternating runs. This includes frame generation, H.264 encoding and MP4 writing.

| Renderer | Time | Processing fps | Output |
| --- | ---: | ---: | ---: |
| **Take One native Blood, parallel (exact YUV)** | **2.06 s** | **875 fps** | 38.48 MB |
| Take One native Blood, serial | 3.32 s | 543 fps | 38.48 MB |
| Scar native x264 lossless (CRF 0) | 6.02 s | 299 fps | 3.26 MB |
| Scar native x264 CRF 14 | 6.35 s | 284 fps | 0.71 MB |

**2.93× faster than Scar lossless on this scene.** All 1,800 frames were independently decoded and compared (SSIM 1.000000 rounded for Scar lossless). Scar's lossless file is about 11.8× smaller, so speed is not the whole story. Both renderers ran natively, not through the browser. Results are for a simple 2D graphics scene, not footage or the full editor.

A separate 60-second native slider-crank export with captions and audio took **6.65 s** cold, **1.43 s** unchanged, and **1.47 s** after changing one second of captions (1,770 of 1,800 frames reused). It is a large exact-mode file (~469 MB).

[Method, limits, reproduction and raw data](portable/bench/README.md) · [Native renderer usage](portable/README.md)

### Native compression · 60-second 1080p30 exports

Blood's optional native predictive H.264 mode reduces file size while preserving the exact-YUV master option. Three alternating cold runs per mode on a shared CPU host.

| Scene | Exact native file | Compressed native file | Reduction | Decoded quality vs Exact |
| --- | ---: | ---: | ---: | ---: |
| Matched animated bars | 38.48 MB | **14.42 MB** | **62.5%** | 64.15 dB PSNR · 0.999798 SSIM |
| Slider-crank + captions + audio | 469.46 MB | **138.54 MB** | **70.5%** | 54.40 dB PSNR · 0.998124 SSIM |

All 1,800 frames were independently decoded in each scene; the audio timing samples were identical. Compression is lossy video, not a byte-identical master, and these files are still larger than optimized delivery encoders. The shared-host timings varied: medians were 4.02/6.55 s exact/compressed for bars and 14.83/14.56 s for slider-crank. See [raw results and reproduction](portable/bench/compression-results.json).

The [local Studio](docs/studio/NATIVE.md) also offers experimental native Exact and Compressed AVC export for its existing rendered timeline (footage, overlays, captions and audio), up to 60 seconds. It retains browser composition and audio/mux logic. In a real six-second, two-video synthetic timeline, native compressed re-export reused all 180 frames and uploaded only 384 bytes of digests, but it was still slower end to end than browser compression. Compact remains the default. [Matched Studio workload and measured times](portable/bench/workspace-results.json).

### Blood AVC encoder · 1080p30 · CPU only

| 30-frame workload | Median encoding time | Median processing fps | FPS range (10 runs) | H.264 bytes |
| --- | ---: | ---: | ---: | ---: |
| Static image | 36.8 ms | **815.5** | 675.6–885.4 | 8,873 |
| Moving title | 37.4 ms | **802.6** | 769.2–931.9 | 50,327 |
| Full-frame pixel changes | 159.9 ms | **187.6** | 160.7–197.1 | 94,493,040 |

Measured 28 December 2026 using the shipped 26,903-byte Blood AVC WebAssembly module on shared Linux x86-64 (AMD EPYC 9V74, 9 visible CPUs, Node 24.24.0). Ten runs per scene, five warm-up frames, then 30 measured frames with an initial keyframe. **Exact YUV mode, not an end-to-end render.** Timing includes encoder calls but excludes generating/copying input frames, compositing, audio, MP4 packaging and disk I/O. Exact mode can produce extremely large high-motion streams; use Compact for normal delivery. These fixtures do not establish superiority over another encoder or actual camera-footage throughput.

The codec's independent decode check also passed: all YUV samples matched across 32 frames in four test sizes, including wide and vertical 1080p.

<details>
<summary>Reproduce and inspect all ten runs</summary>

```sh
# From the repository root, using Node 22.7+:
for i in $(seq 1 10); do node web/codec/bench.mjs; done
DUMP=1 node web/codec/check.mjs
python3 web/codec/decode_check.py
```

Exact measured encoding times in milliseconds (run order):

- Static: 37.0, 41.5, 34.7, 43.5, 35.4, 33.9, 35.4, 44.4, 41.0, 36.6
- Moving title: 38.3, 35.9, 36.8, 37.0, 38.1, 32.2, 39.0, 36.2, 38.5, 37.8
- Full change: 174.7, 164.4, 152.7, 159.3, 160.2, 186.7, 175.9, 159.5, 152.2, 156.1

Source checkout: [9dae4b6](https://github.com/Abinavmoto/Take-one/commit/9dae4b6bd1db0738b6c4185eda4b6b2e14cd9919). Module SHA-256: `f647438fd02563fb3ffe8d9ace9a4500284c5f9da5e7af7882fefe08b361626a`.

</details>

### Full video export · 60 seconds, 1080p30

The 1,800-frame drive-gear animation includes 3D motion, labels, captions, 12 audio timing markers and final MP4 assembly.

| Encoder | Earlier render | Batched-write render | Processing fps (batched) | Output |
| --- | ---: | ---: | ---: | ---: |
| Blood compressed H.264 | 714.43 s | **391.46 s** | 4.60 | 94.50 MB |
| Compact browser H.264 | 533.50 s | **278.01 s** | 6.47 | 55.77 MB |

On the earlier shared Linux CPU/Chromium run (27 December 2026), batching file writes reduced measured total export time. Both resulting files had 1,800 frames, 60 seconds of video, and all 12 audio markers at their expected samples; the corresponding repeat files were byte-identical. Host contention varied, so these are observed runs, not controlled speedup guarantees. No GPU or direct Scar/Remotion comparison was measured for this browser workload.

[Run the benchmark on your own device](https://abinavmoto.github.io/Take-one/docs/studio/?benchmark=1) · [Raw full-render measurements](web/benchmarks/drive-gear.json) · [Full benchmark report](web/RESULTS.md) · [Encoder implementation and checks](web/codec/README.md)

[![Take One Studio: editing an assembly with editable dimensions and a part tree](docs/assets/design.webp)](docs/assets/design.webp)

<a href="docs/assets/tall.webp"><img src="docs/assets/tall.webp" width="49%" alt="Vertical cut with framing guides"></a>
<a href="docs/assets/text.webp"><img src="docs/assets/text.webp" width="49%" alt="Editing a caption with the library hidden"></a>

*Studio screenshots. Select any image to view it in full. The project is an evolving source preview; the hosted Studio may lag the latest main checkout.*

<a id="browser-studio"></a>

## Quick start

Use a current desktop Chromium browser. Open the [hosted Studio](https://abinavmoto.github.io/Take-one/docs/studio/) or run the latest checkout locally:

```sh
git clone https://github.com/Abinavmoto/Take-one.git
cd Take-one
python3 scripts/interview.py --studio
```

Open [http://127.0.0.1:8765/studio/](http://127.0.0.1:8765/studio/). On macOS, **Start Studio.command** starts the same launcher; **Start Interviews.command** opens the full interview index instead. Keep the terminal running. Start only one launcher, and use the same origin to reopen saved work.

1. Choose **File → New project** or explore the example timeline.
2. Import a file, paste a supported link, or record a take.
3. Move through **Cut → Edit → Effects → Color → Audio → Deliver**.
4. Check the 16:9 and 9:16 framing independently.
5. Export MP4 or save a subtitle file. Wait for **Saved locally** before closing; keep your original media separately.

Alternatively, serve the checkout root with `python3 -m http.server 8000 --bind 127.0.0.1` and open [http://127.0.0.1:8000/docs/studio/](http://127.0.0.1:8000/docs/studio/). A file URL will not load the modules. Browser storage is specific to the origin and browser profile.

## What you can make

| Workflow | How to start |
| --- | --- |
| Screen + webcam walkthrough | **Record** → Screen, Camera, Mic; camera uses a right-hand Layout inset. Edit the independent tracks. |
| Interview or podcast shorts | **Interviews** → choose video, load SRT or index local speech, search, keep a range and save a draft. |
| Long talk into short clips | **Make shorts** → import footage and captions; review continuous excerpts instead of inventing new speech. |
| Product or machine explainer | **Design 3D** or import a model; orbit, keyframe and add named-part callouts. |
| Moving-part video | **Track subject** with Covryn; review tracked, lost and likely cut segments, then attach a motion graphic. |
| Caption-only or narrated video | Import a TXT script or SRT, add a still/video if desired, or generate local speech from a script. |
| Social export | **Export → Both** for wide and vertical movies, with independent framing and shared edit timing. |

### Unified workspace

[Workspace guide](web/WORKSPACE.md) · [Production checks and limitations](web/RESULTS.md)

- **Projects and Media:** named versions, independent copies, undo/redo, shared source storage, import and recording.
- **Cut and Edit:** source/program preview, in/out selection, trim, split, linked clips, ripple delete, keyframes and track visibility.
- **Effects and Color:** titles, diagrams, annotations, 3D, tracking, brightness, contrast and saturation with a sampled histogram.
- **Audio:** clip/track gain, mute, solo, pause review, local captions, voice recording and script voice-over.
- **Deliver:** 360p, 720p or 1080p MP4, stills, SRT and reviewed batch exports.

Projects save locally in browser storage. Project history and interview draft history are separate; opening another project resets active undo history. Clearing site data can remove work. Keep original files and export backups.

## Paste a link (YouTube, X and direct media)

**Paste a link** is available in the Studio import flow and the storyboard importer. Import only media you own or are authorized to use.

- **Direct media:** works when the file host permits cross-origin browser downloads (CORS).
- **YouTube watch, Shorts and youtu.be / X post URLs:** require a configured import relay. The static Studio cannot resolve and download those post pages by itself.
- **After import:** the clip is saved in Media. Use available timed captions or choose local transcription; auto-transcribe is optional.

The repository includes a small optional [Cloudflare Worker relay](relay/README.md). No hosted relay is configured by default. To use your own authorized relay, follow its setup guide:

```sh
cd relay
npx wrangler@4 login
npx wrangler deploy
```

Paste the returned Worker URL into **Relay URL** in Studio. This deploys a separate service in your Cloudflare account; it is not required for local files. The relay is restricted to supported media hosts and approved origins. Public posts only; private, age-gated, removed or unavailable media cannot be imported this way. Downloads are limited to 512 MiB. Platform lookup APIs are unofficial and can change or fail, so successful live YouTube/X resolution is not guaranteed. Keep the original local file as a fallback.

## Turn a full interview into shorts

[Full interview guide](web/cuts/INTERVIEWS.md) · [Local English and Tamil transcription](web/transcription/README.md)

1. Choose **Interviews** and select an original recording or video with its SRT. Long recordings (over 15 min or 512 MiB) open the index automatically.
2. Import timed subtitles or download the local English/Tamil speech pack. Index in two-minute checkpoints; pause, relink the original source and resume after reopening.
3. Search phrases across the transcript, or compare **Motivational** and **Engineering** suggestions. Check the original audio, context, speaker, numbers and qualifications before keeping a cut.
4. Save named independent drafts and open **Edit timeline** for further work. Correct captions, trim or link tracks, and check both layouts.
5. Under **Drafts & export**, approve the reviewed cuts and export a batch. Reopen the same destination folder to verify and resume completed exports; changed drafts need fresh review.

A two-hour interview is a searchable source, not a two-hour timeline. The editable timeline is limited to one hour at 30 fps; interview excerpts have a 296-second source-span bound. Suggestions use heuristics, not guaranteed editorial or popularity scores.

**Optional online review:** select **Review online request**, redact the intended lines, verify the exact request and separately approve sending it to a trusted chat-completions relay/model. No model is configured by default. Accepting a suggested edit is a separate decision. [Setup and privacy](web/review/README.md).

## Record and repair audio

Select **Record** for separate screen, camera and mic tracks. The recorded camera uses the right-hand inset; use Layout in the Inspector to adjust it. For an existing recording, **Make shorts → Screen + webcam** lets you use a separate mic file with signed time offsets.

Choose **Reduce video load** if recording is unstable. The capture engine detects timestamped audio gaps and preserves alignment using silence when input is missing. Review the saved warning using **Audio gap**. For important sessions, record an independent WAV and listen back before export. **Replace voice from WAV** validates a clean aligned PCM replacement and retains linked trims, offsets and gain. It cannot recover audio that the device never delivered. [Capture and recovery guide](web/audio/capture/README.md) · [Recording setup](CAST-SETUP.md)

- **Transcribe:** local English or Tamil captions from an audio/video clip; review timing, wording and technical terms.
- **Generate voice-over:** local [Kokoro speech synthesis](web/tts/README.md) from a text script, with an audio clip and optional editable captions. First use downloads the voice pack; generated speech is not voice cloning.
- **TXT/SRT:** text becomes timed caption cards by reading speed; SRT preserves cue times. Silent video imports without a blocking audio warning.

## 3D and motion graphics

[Design a part](https://abinavmoto.github.io/Take-one/docs/studio/?design=1) · [60-second gear example](https://abinavmoto.github.io/Take-one/docs/studio/?lesson=gear) · [Design walkthrough](web/design/README.md) · [Motion graphics](web/motion/README.md) · [Tracking guide](web/tracking/README.md)

Import OBJ with MTL, GLB/glTF, or STEP/STP CAD assemblies. STEP tessellation runs locally in a worker using a downloaded, pinned OpenCascade WebAssembly pack. Parts retain names and available colors. Add a model to the timeline, orbit and keyframe it, then choose **Part callouts**. Search parts, hide fasteners or pick on preview. Hidden anchors remain readable at reduced opacity; named-part leaders follow the animated model.

Select a video clip and choose **Track subject** to follow a visual detail with the single-target Covryn port. Check tracked, lost and cut segments; **Split at …** applies proposed scene changes. Manual tracking stops at likely scene cuts and may need a new seed. It is not person recognition, multi-object identity tracking, or a guarantee of tracking through zoom, occlusion or hard cuts.

[![Create a storyboard from a brief](docs/assets/storyboard.webp)](docs/assets/storyboard.webp)

In [Create with AI](https://abinavmoto.github.io/Take-one/docs/studio/?create=1), describe an engineering explainer, review the proposed storyboard and open the timeline. The base planner uses a local classifier, templates and shot scoring. The included procedural gear, slider-crank and spring examples can be edited without footage; other topics need supplied media or models. A compatible local browser AI model can assist with caption/shot suggestions if available.

## Export

| Option | Output / purpose |
| --- | --- |
| **Compact** (default) | Browser H.264 + AAC-LC, faststart MP4 for ordinary social exports; requires a compatible browser encoder. |
| **Blood · Compressed H.264** | Blood software video encoder, AAC-LC in MP4. |
| **Blood · Exact YUV** | Preserves converted 4:2:0 samples; considerably larger files possible. |
| **ALAC** (optional audio) | Lossless audio master in MP4; not the recommended choice for X. |

360p, 720p and 1080p at 30 fps. At 1080p, wide = 1920×1080 and tall = 1080×1920. **Compact + AAC-LC** is the X-ready file-format choice, not a promise that an upload will be accepted. Check playback on the target platform. Safe-area guides are preview-only. Hide caption tracks for a clean export and save SRT separately.

See [measured 1080p performance](web/RESULTS.md) and [benchmark this device](https://abinavmoto.github.io/Take-one/docs/studio/?benchmark=1). Results are tied to the documented device and fixtures, not general real-time performance guarantees.

## Native Mac and portable renderer

The browser Studio, native source editor and standalone Blood renderer are separate builds.

- [Take One Blood for Apple Silicon](mac/README.md): [v0.1.0-alpha.1 unsigned Mac installer](https://github.com/Abinavmoto/Take-one/releases/download/v0.1.0-alpha.1/Take-One-0.1.0-alpha.1-macOS-arm64-unsigned.pkg) exports narrated animation or still-photo MOVs at 640×360 or 360×640. macOS 15+. It is unsigned/not notarized; keep system protections enabled.
- Native full editor: Apple Silicon, macOS 15+, Xcode Command Line Tools 16.3+ with C23. Source build uses Apple media/graphics frameworks; actual device capture, signing, playback and MP4 output still need macOS verification.
- [Portable renderer](portable/README.md): separate Blood software rasterizer for JPEG MOV/PCM and exact H.264 MP4/ALAC; optional HD, parallel rendering and local incremental cache.

### Start on a Mac

```sh
git clone https://github.com/Abinavmoto/Take-one.git
cd Take-one
bash Setup.command
bash Verify.command
open studio/target/TakeOne.app
```

Review the scripts before running them. The first build downloads pinned sources and tools from GitHub. It builds the recorder, editor, portable renderer and MCP server locally. Apps are signed ad hoc and have no Apple notarization. Keep the checkout in its original location after setup. Verification uses temporary projects and does not turn on a camera or microphone.

Open a copy of the sample with **⌘T**. To make a private working folder from a fresh checkout, run

```sh
mkdir -p projects
demo="$(mktemp -d "$PWD/projects/Practice.XXXXXX")"
cp -R examples/Narrate/. "$demo/"
mkdir -p "$demo/media" "$demo/library" "$demo/films"
open "$demo"
```

Select that folder in the editor. **Space** plays, **S** splits, and **G** toggles the framing guides in the preview. The command strip includes Record, Voice, CC, SRT and Export MP4. Visibility and audio mute can be changed independently on each track.

The three demos use source-generated graphics. Those examples need no recorded footage or voice samples. Wide and Tall are 20-second examples. Narrate shows the working principle of a tracker in an 18-second animation with eight timed captions. The truck positions are illustrative.

### Try a native voice-over

1. Open your copy of Narrate. Play it once while reading the lines in script.txt.
2. Use **Record** to open Bloodcast. Enable the microphone and select the screen or window to capture. Wear headphones, record your read, stop and save the take. Close Bloodcast before importing.
3. Set the playhead to zero. Choose **Voice** and select only the take's mic.m4a. The existing caption blocks remain editable. Trim the lead-in and adjust the caption timing to match your reading.
4. Use **SRT** for subtitles and **⌘E** for an MP4 export. The app does not clone a voice, synthesize narration or transcribe audio in this build.

### Native rendering paths

| Use | Runs locally with | Output |
| --- | --- | --- |
| Screen or camera edits, voice, captions and programmable films | Bloodline and Bloodshot with Apple graphics and media frameworks | H.264 MP4 with AAC |
| Short engineering animations and still-photo moves with optional WAV | Standalone software rasterizer, H.264 and movie writers in Blood | JPEG MOV + PCM or exact H.264 MP4 + ALAC |

The Mac editor explicitly selects AVFoundation. A failed native encode reports an error instead of launching FFmpeg. Apple media services, Metal, C and Objective-C bridges remain part of the desktop application. Neither path requires Cairo or an FFmpeg install. The portable tool is a separate, limited renderer.

```sh
studio/target/take-one-render slider.mov
studio/target/take-one-render vertical.mov --vertical
```

### Connect Codex

After installing the Codex CLI, choose **one** of these commands from the checkout. Each creates a fresh project copy.

```sh
# Read-only tools for the saved timeline and captions
bash mcp/connect.sh --demo

# Or allow editing, project checks and export on a fresh demo
bash mcp/connect.sh --demo --trusted
```

Start a fresh session. Ask “Use Take One to list the clips and show the first three captions.” In trusted mode, try “Shorten the first caption to ‘Watch the truck.’ Render a still at one second so I can review it.”

The server uses local standard input and output. The Codex client can share tool results, including captions and local paths, with the configured model. The editor works independently of Codex. Only trust projects whose scripts you have reviewed. [All eleven tools, switching projects and removal](mcp/README.md).

## Developer and automation

[Browser API and Playwright example](docs/studio/AUTOMATION.md) · [Blood implementation plan](web/PLAN.md) · [Blood video codec](web/codec/README.md) · [Graphics backend](web/audio/GRAPHICS.md) · [Speech engine](web/audio/README.md)

Headless browsers can use `window.takeone` (API 1.1.0) to import files or links, edit clips and keyframes, add part callouts, generate speech, transcribe and export. It does not automate recording, Interviews or the 3D designer. Native Codex MCP is separate (see above).

## Verification

The repository contains unit, browser and media-output tests. The [browser production checks](web/RESULTS.md) document observed results on shared Linux Chromium, including local speech, audio-clock and verified delivery tests. The latest merged changes include browser smoke coverage for the seven sample workflows and targeted tests for camera inset, TXT/SRT, silent import, caption handoff, scene boundaries, part callouts, STEP and export defaults.

Run from the repository root after installing Python 3, Playwright, Chromium, NumPy, FFmpeg/FFprobe and Node as needed for the tests. FFmpeg and FFprobe are independent test/oracle tools, not dependencies of the ordinary Studio runtime.

```sh
node --test relay/parse.test.mjs relay/worker.test.mjs
node --test tests/web/tracking_segments.mjs web/tracking/kernel.test.mjs
CHROMIUM=/path/to/chrome python3 tests/web/url_import.py
CHROMIUM=/path/to/chrome python3 web/tests/record_inset.py
CHROMIUM=/path/to/chrome python3 web/tests/sample_flows.py
```

Run heavier browser checks one at a time. The link-import test uses local media and a mock relay; it does not establish live YouTube/X availability. Recording tests use fake devices. Recent tracking/callout PR reports ([#11](https://github.com/Abinavmoto/Take-one/pull/11), [#12](https://github.com/Abinavmoto/Take-one/pull/12)) noted an audio-recovery decoded-sample failure; it needs a fresh targeted check before claiming that the full latest regression suite is green. A physical microphone, actual long-interview throughput, Mac performance, external AI model behavior and platform playback still need real-device verification.

Core tests: [tests/README.md](tests/README.md) · [Portable tests](portable/README.md) · [MCP verification](mcp/README.md).

## License

Take One is licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`). Third-party software, models, fonts and media are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

- [Bloodline](https://github.com/iway1/bloodline/tree/2d64b81ef3962d3575af74569ba1892541be1d3b) by Isaac Way, adapted for Take One. [MIT license](studio/LICENSE).
- [Bloodshot](https://github.com/anomalyco/bloodshot/tree/a365c3b051841d321032bde2e30b309873d7eafa) by Anomaly. [License notice](studio/licenses/bloodshot.txt).
- [Bloodcast](https://github.com/alexeira/bloodcast/tree/477b2244fbf458d2e4d039312b9c8f5deb88589a) is built locally or reused if installed.
- [Blood](https://github.com/anomalyco/blood/tree/f3fc22cb0beab5bef698feaf274a7d472deb61af) supplies the compiler, standard library and packages.
- The website uses [OpenMono](docs/fonts/OpenMono-OFL.txt) with [Anton](docs/fonts/anton-OFL.txt) lettering in the wordmark. Both are licensed under the SIL Open Font License and sourced from [Blood’s site](https://github.com/anomalyco/blood/tree/72509333f43cbdfae3cb6d24b300289b18a35462/site/vendor/landing-base/public/fonts).
