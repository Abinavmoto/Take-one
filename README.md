<h1><img src="docs/assets/wordmark.svg" width="470" alt="Take One"></h1>

[Make shorts](https://abinavmoto.github.io/Take-one/docs/studio/?shorts=1) · [Create with AI](https://abinavmoto.github.io/Take-one/docs/studio/?create=1) · [Record](https://abinavmoto.github.io/Take-one/docs/studio/?record=1) · [Studio](https://abinavmoto.github.io/Take-one/docs/studio/) · [Workflow and examples](web/director/WORKFLOW.md)

Make an engineering video locally. Open [Take One Studio](https://abinavmoto.github.io/Take-one/docs/studio/) in a desktop browser. Record screen, camera and voice, edit a multitrack timeline and export a 1080p MP4. The geometry engine, speech filters, pause classifier, compressed H.264 encoder and MP4 writer run [Blood](https://blood-lang.org/) compiled to WebAssembly.

**[Local editing workspace](web/WORKSPACE.md)** · This feature branch adds Projects, Media, Cut, Edit, Effects, Color, Audio and Deliver in the browser. Use the local launcher below to try this checkout. Hosted links may still show the main release. Versions share the original media. Move or split linked clips together, keep separate framing for wide and vertical, and mix audio before rendering.

**[Optional online review](web/review/)** · In Interviews, pick a range and choose **Review online request**. Check specific lines, redact copies and inspect the exact request. Sending once requires a trusted chat-completions relay, model and explicit approval. Accepting a suggested range is a separate decision. No provider is configured by default.

**[Recording and recovery](web/audio/capture/)** · Record independent tracks or use a separately recorded mic in Make shorts. The new Blood capture engine reports interruptions and validates replacement WAV files. The delivery engine checks retained camera and mic coverage and verifies finished exports before reuse. See the [browser checks and limits](web/RESULTS.md).

**[Index an entire interview](web/cuts/INTERVIEWS.md)** · In this checkout, open **Start Studio.command** on a Mac with Python 3, or run `python3 scripts/interview.py --studio`. Choose **Interviews** for a recording, **New storyboard** for a new sequence, or **Edit pauses** on the timeline for an existing clip. The separate **Start Interviews.command** launcher opens the index directly. Search local English or Tamil speech and timed subtitles, check answers against the original, and queue reviewed edits in both orientations. A saved checkpoint survives a reload while browser storage is available.

**[Turn a long talk into shorts](web/cuts/)** · Load timed subtitles or transcribe a selected range in English or Tamil. Review up to five continuous excerpts, keep the speaker's own words, choose a look and build a timeline. For a walkthrough, select **Screen + webcam** and add a separate mic. For a machine, [track a part with Covryn](web/tracking/) and attach [a motion graphic](web/motion/).

[Mac renderer installer](https://github.com/Abinavmoto/Take-one/releases/download/v0.1.0-alpha.1/Take-One-0.1.0-alpha.1-macOS-arm64-unsigned.pkg) (unsigned alpha) · [Website](https://abinavmoto.github.io/Take-one/) · [Try the studio](https://abinavmoto.github.io/Take-one/docs/studio/) · [Build for Mac](#start-on-a-mac) · [Codex MCP](mcp/README.md) · [Portable renderer](portable/README.md) · [Recording setup](CAST-SETUP.md)

[Design a 3D part](https://abinavmoto.github.io/Take-one/docs/studio/?design=1) · [Edit the 60-second gear example](https://abinavmoto.github.io/Take-one/docs/studio/?lesson=gear) · [Illustrated walkthrough](web/design/) · [Measured 1080p performance](web/RESULTS.md) · [Benchmark this device](https://abinavmoto.github.io/Take-one/docs/studio/?benchmark=1)

[![Assembly tree, drive gear and editable dimensions in the 3D designer](docs/assets/design.webp)](docs/assets/design.webp)

<a href="docs/assets/tall.webp"><img src="docs/assets/tall.webp" width="49%" alt="Vertical 9:16 cut with framing guides"></a>
<a href="docs/assets/text.webp"><img src="docs/assets/text.webp" width="49%" alt="Editing the crank caption with the library hidden"></a>

*Browser studio · Select any image for the full 2880 × 1800 screenshot.*

**[Take One Blood for Apple Silicon](mac/README.md)** runs on macOS 15 or later. The [first alpha](https://github.com/Abinavmoto/Take-one/releases/tag/v0.1.0-alpha.1) exports narrated animations or still photos with highlighted captions to 640 × 360 and 360 × 640 MOVs. The package is unsigned and has no Apple notarization. macOS may block downloaded copies. The full source editor below is a separate build with Apple media frameworks.

**Source preview.** The desktop app needs macOS 15 or newer, Apple Silicon and Xcode Command Line Tools 16.3 or newer with C23 support. The Linux checks cover Blood source, portable rendering, the example timelines and MCP. Desktop capture, signing, playback and native MP4 export still need verification on macOS.

## Start on a Mac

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

The three demos use source-generated graphics. Those examples need no recorded footage or voice samples. The web editor ships its three compiled WebAssembly modules. Wide and Tall are 20-second examples. Narrate shows the working principle of a tracker in an 18-second animation with eight timed captions. The truck positions are illustrative.

## Try a voice-over

1. Open your copy of Narrate. Play it once while reading the lines in script.txt.
2. Use **Record** to open Bloodcast. Enable the microphone and select the screen or window to capture. Wear headphones, record your read, stop and save the take. Close Bloodcast before importing.
3. Set the playhead to zero. Choose **Voice** and select only the take's mic.m4a. The existing caption blocks remain editable. Trim the lead-in and adjust the caption timing to match your reading.
4. Use **SRT** for subtitles and **⌘E** for an MP4 export. The app does not clone a voice, synthesize narration or transcribe audio in this build.

## Two rendering paths

| Use | Runs locally with | Output |
| --- | --- | --- |
| Screen or camera edits, voice, captions and programmable films | Bloodline and Bloodshot with Apple graphics and media frameworks | H.264 MP4 with AAC |
| Short engineering animations and still-photo moves with optional WAV | Standalone software rasterizer and QuickTime writer in Blood | JPEG MOV with optional PCM |

The Mac editor explicitly selects AVFoundation. A failed native encode reports an error instead of launching FFmpeg. Apple media services, Metal, C and Objective-C bridges remain part of the desktop application. Neither path requires Cairo or an FFmpeg install. The portable tool is a separate, limited renderer.

```sh
studio/target/take-one-render slider.mov
studio/target/take-one-render vertical.mov --vertical
```

## Connect Codex

After installing the Codex CLI, choose **one** of these commands from the checkout. Each creates a fresh project copy.

```sh
# Read-only tools for the saved timeline and captions
bash mcp/connect.sh --demo

# Or allow editing, project checks and export on a fresh demo
bash mcp/connect.sh --demo --trusted
```

Start a fresh session. Ask “Use Take One to list the clips and show the first three captions.” In trusted mode, try “Shorten the first caption to ‘Watch the truck.’ Render a still at one second so I can review it.”

The server uses local standard input and output. The Codex client can share tool results, including captions and local paths, with the configured model. The editor works independently of Codex. Only trust projects whose scripts you have reviewed. [All eleven tools, switching projects and removal](mcp/README.md).

## Browser studio

**Start from a brief.** In [Create with AI](https://abinavmoto.github.io/Take-one/docs/studio/?create=1), try “Make a 30-second explainer about an 18-tooth gear driving a 54-tooth gear. Add an exploded view and export for YouTube and X.” Choose **Build storyboard**, change a shot and open the result in Studio. Select **Export → Both** for two MP4s. Keep both downloads before closing. See the [guide](web/director/WORKFLOW.md) and [Blood Anything port](web/director/README.md).

[![Editing a proposed storyboard](docs/assets/storyboard.webp)](docs/assets/storyboard.webp)

The base planner uses a small local classifier, templates and shot scoring. A compatible preinstalled browser AI model can help rewrite captions and suggest sampled shots. The three procedural examples cover gear pairs, a slider–crank and a spring guide. Other subjects need supplied footage, images or meshes.

Run [the editor](https://abinavmoto.github.io/Take-one/docs/studio/) on HTTPS or use `python3 -m http.server 8000 --bind 127.0.0.1` at the repository root and visit [localhost](http://127.0.0.1:8000/docs/studio/). No account, Mac installer, media server, FFmpeg or Cairo installation is required. Opening the HTML with a file URL cannot load the modules.

1. Start with the 12-second mechanism or choose **File → New project**. Browser storage holds one active Studio project plus separate interview indexes and saved drafts. Replacing the active project clears its timeline. Clearing site data can remove all local work. Keep original media and export finished movies.
2. Select **Record** and allow the devices you need. The camera starts as an inset when sharing a display. Use **File → Record voice-over** for narration, or **File → Generate voice-over** to speak a pasted script locally. Shared sound depends on browser support. Choose **Import files** or **Paste a link**, or drag in video, audio, still images, SRT, a plain TXT script, a triangulable OBJ (with its MTL for original colors), a GLB/glTF, or a STEP/STP assembly. A TXT script is split into caption cards by line, or by sentence when the file is one paragraph, and timed by reading speed across the current timeline or a default duration. SRT keeps its own cue times. Direct media links download in the browser when the host allows it; YouTube and X posts need a relay URL.
3. Press **Space** to play, use arrows to step and **S** to split. Drag edges to trim. Drag the middle to move a clip between compatible tracks. Click a track name to reorder or remove it. Upper tracks appear in front. Use the eye and speaker controls independently.
4. Select **Design 3D**. Choose a part, edit dimensions, drag to orbit and click **Add to timeline**. The new clip includes two camera keys. Select it and click **Edit 3D design** to make changes. See the [gear walkthrough](web/design/) or choose **File → Load 60 s gear example** to replace the current project.
5. Select narration and choose **Transcribe**. Install the optional [English or Tamil pack](web/transcription/) once from disk or by download. Check the wording and timing, choose **Add captions** and highlight phrases in the inspector. To speak a script instead, choose **Generate voice-over** and the optional [Kokoro pack](web/tts/). Download SRT from **File**. **Edit pauses** detects pauses separately. Audition proposed cuts and apply them across synchronized layers. Avoid cuts through words.
6. Switch to **9:16** and press **G** for action-safe and title-safe guides. On a vertical frame, **UI** adds the areas typically covered by Shorts, Reels and X controls. Guides stay in the preview and are not drawn into the export. The first switch to the other aspect fits 3D models and moves titles into the safe area; **Fit to frame** in the inspector repeats the model fit. **Export** offers 360p, 720p and 1080p at 30 fps. **Compact** with **AAC-LC** is the default and is the X-ready choice. **Blood · Compressed H.264** remains available. **Blood · Exact YUV** preserves converted 4:2:0 samples but can approach 95 MB/s. All three write AAC-LC audio (192 kbps stereo, from the browser's encoder where it has one, otherwise from Blood) in a faststart MP4. **Audio → ALAC** is an opt-in lossless master that X rejects. Blood writes all three MP4 containers. Check playback on the target device.

**Caption-only video.** Choose **File → New project**, then **Import files** or drop a TXT script or an SRT. The studio adds a caption track. Import a silent video or a still if you want a picture under the captions. A video with no audio track imports without a warning.

Headless browsers and agents can edit through [`window.takeone`](docs/studio/AUTOMATION.md): load a project, import media, set keys and part callouts, speak a script, transcribe a clip, then export an MP4.

The browser handles recording, media decoding, audio mixing, storage and the interface. [WebGPU](web/audio/GRAPHICS.md), WebGL 2 and a CPU renderer support the 3D view. Optional Vosk and IndicConformer recognition runs locally in workers. Optional Kokoro speech synthesis also runs locally after the first voice-over download. The single-target Covryn port and motion math run in Blood WebAssembly. Models use editable dimensions, sketches and groups. The editor lacks general mesh sculpting, rigging and managed colour workflows. No Resolve or Blender installation is required.

See the [implementation plan](web/PLAN.md), [production checks and limits](web/RESULTS.md), [H.264 format](web/codec/README.md) and [speech model and training data](web/audio/README.md). The Mac installer and native editor have separate feature sets. GitHub Pages serves the website and studio from the root of `main`.

## Making your own video

| Action | How to use it |
| --- | --- |
| Add footage | Drop an MP4 or MOV into the window. **Add take** appends a Bloodcast export with the recorder's edits and enabled audio mixed in. |
| Record narration separately | Record with Bloodcast, then select **Voice** and pick the raw mic file. The editor copies it to the project as a separate clip with low-cut, compression and limiting. The camera and screen recordings stay separate in the take folder. |
| Add an existing take with timing | Choose **Voice** and select **cast.json** alone. This reads the enabled mic offset and any visible, previously saved word cues. It uses the original recording clock. Edits in Bloodcast such as cuts, gain, speed or trims do not transfer to this raw import. |
| Create captions from a script | In the browser studio, choose **Import files** or drop a UTF-8 TXT script. Each line becomes a caption card; a single paragraph is split on sentences. Cards are timed by reading speed across the current timeline, or over a default duration on an empty project. The Mac editor still uses **Voice** with an audio file and TXT in the same folder, one short line per card, up to 14 words. |
| Use timed subtitles | Select audio plus UTF-8 SRT in **Voice**, or choose SRT alone in **CC**. Cue times are relative to the playhead. Use ordinary SRT without formatting codes. Keep cues in chronological order, without overlaps. SRT imports show the whole cue together. |
| Make a caption-only video | In the browser studio, start a new project and import a TXT script or an SRT. Add a silent video or still first if you want a picture under the captions. The Mac editor still uses **CC** after adding video: TXT spreads the script over the remaining timeline, SRT keeps exact times, and cast.json supplies Bloodcast word timings. |
| Edit and export | Drag and trim blocks, press S to split, or change controls as described below. The download icon saves the selected caption lane, defaulting to Captions. For a clean video plus sidecar subtitles, hide the caption track before MP4 export. |
| Change aspect ratio | Duplicate the project first. Edit width and height in project.json with the editor closed. The caption template adapts to the canvas. Video crop and individual script layouts can require manual adjustment. |

**Avoid doubles.** If you import the same take as both video and separate narration, mute the embedded audio or disable the mic before rendering the video in Bloodcast, then use the raw mic file. Apply a similar rule for captions already burned into footage. If the recorder has changed the timing, use an SRT matched to that final cut. Later edits to one independent track do not automatically ripple to the others.

## Caption styling and sound

Each imported batch shares a local copy of `studio/templates/caption.blood`. Text stays in the timeline as data. In the editor's terminal (⌘J) use these commands from the project folder with the built `bloodline` executable. If the command is unavailable on PATH, use the full path to `studio/target/bloodline`. Check the actual names with `bloodline state` first.

```sh
bloodline set cc-1 "Line1=See that truck" "Line2=on the right?" Accent=#77f2c6 Height=0.74 Size=1.08 Plate=true
bloodline set cc-1 "Timings=0:0.3,0.3:0.7,0.7:1.0,1.0:1.4,1.4:1.6,1.6:2.1"
bloodline fx timeline add duck down=12
bloodline levels
bloodline check
```

Height runs from 0 to 1 down the canvas. Size runs from 0.5 to 1.5. Timings use seconds from the start of each caption, with one interval per space-separated word across both lines. Empty or mismatched timing lists give plain subtitles. After an edit that changes the number of words, update or clear the timings. Use short lines and review Tamil glyph placement on the actual Mac. SRT files preserve phrase timing and text, without word emphasis or colors. Duck reduces the background lane when other non-ducked tracks have audio. It is optional and responds to any sound on those tracks.

## Verification

[Core and caption tests](tests/README.md) cover the mixer, timing, text, geometry and generated scenes. [MCP tests](mcp/README.md) use an isolated client and a CLI fixture. [Portable tests](portable/README.md) inspect the rendered output. On macOS, Verify.command also checks native libraries and decodes two frames of a freshly encoded one-second MP4. Try a short non-sensitive recording before a full session.

## License

Take One is licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`). Third-party software, models, fonts and media are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

- [Bloodline](https://github.com/iway1/bloodline/tree/2d64b81ef3962d3575af74569ba1892541be1d3b) by Isaac Way, adapted for Take One. [MIT license](studio/LICENSE).
- [Bloodshot](https://github.com/anomalyco/bloodshot/tree/a365c3b051841d321032bde2e30b309873d7eafa) by Anomaly. [License notice](studio/licenses/bloodshot.txt).
- [Bloodcast](https://github.com/alexeira/bloodcast/tree/477b2244fbf458d2e4d039312b9c8f5deb88589a) is built locally or reused if installed.
- [Blood](https://github.com/anomalyco/blood/tree/f3fc22cb0beab5bef698feaf274a7d472deb61af) supplies the compiler, standard library and packages.
- The website uses [OpenMono](docs/fonts/OpenMono-OFL.txt) with [Anton](docs/fonts/anton-OFL.txt) lettering in the wordmark. Both are licensed under the SIL Open Font License and sourced from [Blood’s site](https://github.com/anomalyco/blood/tree/72509333f43cbdfae3cb6d24b300289b18a35462/site/vendor/landing-base/public/fonts).
