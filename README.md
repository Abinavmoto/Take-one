<h1><img src="docs/assets/wordmark.svg" width="470" alt="Take One"></h1>

A local video editor for Apple Silicon, built with [Blood](https://blood-lang.org/). Record your screen and mic with **Bloodcast**, edit footage and captions in **Bloodline**, and animate diagrams with **Bloodshot**.

[Mac renderer installer](https://github.com/Abinavmoto/Take-one/releases/download/v0.1.0-alpha.1/Take-One-0.1.0-alpha.1-macOS-arm64-unsigned.pkg) (unsigned alpha) · [Website](https://abinavmoto.github.io/Take-one/) · [Try the studio](https://abinavmoto.github.io/Take-one/docs/studio/) · [Build for Mac](#start-on-a-mac) · [Codex MCP](mcp/README.md) · [Portable renderer](portable/README.md) · [Recording setup](CAST-SETUP.md)

[![Browser studio at 16:9 with the connecting rod highlighted above the timeline](docs/assets/wide.webp)](docs/assets/wide.webp)

<a href="docs/assets/tall.webp"><img src="docs/assets/tall.webp" width="49%" alt="Vertical 9:16 cut with framing guides"></a>
<a href="docs/assets/text.webp"><img src="docs/assets/text.webp" width="49%" alt="Editing the crank caption with the library hidden"></a>

*Browser preview · Select any image for the full 2880 × 1800 screenshot.*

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

The three demos use source-generated graphics. There are no recorded videos, voice samples or generated binaries in the checkout. Wide and Tall are 20-second examples. Narrate shows the working principle of a tracker in an 18-second animation with eight timed captions. The truck positions are illustrative.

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

## Browser preview

Open [the browser studio](https://abinavmoto.github.io/Take-one/docs/studio/) or run `open docs/studio/index.html` on your Mac. The website works offline from a checkout. The slider-crank demo runs in the browser on a generated 12-second scene.

- Press **Space** to play, drag the playhead or use **←** and **→** to step one frame.
- Select **9:16** and press **G** to check the vertical framing.
- Edit a caption and its highlighted phrase. Save a PNG of the current frame or download the four edited cues as SRT.

Edits last until you reload. Recording, private projects, voice tracks and MP4 export live in the Mac app. GitHub Pages publishes from the root of `main`. The landing page is `index.html`, with its assets and studio in `docs/`.

## Making your own video

| Action | How to use it |
| --- | --- |
| Add footage | Drop an MP4 or MOV into the window. **Add take** appends a Bloodcast export with the recorder's edits and enabled audio mixed in. |
| Record narration separately | Record with Bloodcast, then select **Voice** and pick the raw mic file. The editor copies it to the project as a separate clip with low-cut, compression and limiting. The camera and screen recordings stay separate in the take folder. |
| Add an existing take with timing | Choose **Voice** and select **cast.json** alone. This reads the enabled mic offset and any visible, previously saved word cues. It uses the original recording clock. Edits in Bloodcast such as cuts, gain, speed or trims do not transfer to this raw import. |
| Create captions from a script | Put an audio file and UTF-8 TXT file in the same folder. With **Voice**, select both in the same file dialog. Use one short line per card, up to 14 words. Word highlights are estimated from the audio duration and word counts. |
| Use timed subtitles | Select audio plus UTF-8 SRT in **Voice**, or choose SRT alone in **CC**. Cue times are relative to the playhead. Use ordinary SRT without formatting codes. Keep cues in chronological order, without overlaps. SRT imports show the whole cue together. |
| Make a caption-only video | Add video first. Place the playhead at the start, press **CC**, and choose TXT to spread the script over the remaining timeline or SRT for exact times. CC also accepts saved Bloodcast word timings from cast.json. |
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

## Credits

- [Bloodline](https://github.com/iway1/bloodline/tree/2d64b81ef3962d3575af74569ba1892541be1d3b) by Isaac Way, adapted for Take One. [MIT license](studio/LICENSE).
- [Bloodshot](https://github.com/anomalyco/bloodshot/tree/a365c3b051841d321032bde2e30b309873d7eafa) by Anomaly. [License notice](studio/licenses/bloodshot.txt).
- [Bloodcast](https://github.com/alexeira/bloodcast/tree/477b2244fbf458d2e4d039312b9c8f5deb88589a) is built locally or reused if installed.
- [Blood](https://github.com/anomalyco/blood/tree/f3fc22cb0beab5bef698feaf274a7d472deb61af) supplies the compiler, standard library and packages.
- The website uses [OpenMono](docs/fonts/OpenMono-OFL.txt) with [Anton](docs/fonts/anton-OFL.txt) lettering in the wordmark. Both are licensed under the SIL Open Font License and sourced from [Blood’s site](https://github.com/anomalyco/blood/tree/72509333f43cbdfae3cb6d24b300289b18a35462/site/vendor/landing-base/public/fonts).
