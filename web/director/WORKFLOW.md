# From a brief to two MP4s

[Create with AI](https://abinavmoto.github.io/Take-one/docs/studio/?create=1) · [Record a take](https://abinavmoto.github.io/Take-one/docs/studio/?record=1) · [Open Studio](https://abinavmoto.github.io/Take-one/docs/studio/)

## Try this first

> Make a 30-second explainer about an 18-tooth gear driving a 54-tooth gear. Separate the parts, zoom in and highlight the reduction. Export for YouTube and X.

1. Paste this in **Create with AI**. The preview uses the tooth counts in the brief. Confirm the length and delivery. For a first try, leave the source list empty. Uncheck existing media if needed.
2. Choose **Build storyboard**. Select a shot to preview it. Drag the slider to inspect the animation. Switch between **16:9** and **9:16**. You can move, insert and delete shots, edit their lengths, replace a visual or adjust a highlighted phrase. The total updates as you edit.
3. Choose **Open in Studio** to apply the draft as editable tracks. Select a 3D shot to edit dimensions and keyframes. For a voice-over, return the playhead to the beginning and use **File → Record voice-over**. Without an audio source the movie is silent.
4. Check the framing, spelling and audio. Choose **Export → Both → Render both**. Download each MP4 before closing the window. The first link remains available if you cancel the second render. Each download must fit in 512 MiB. For a larger export choose the current view and use a browser with direct file saving.

![Brief and live gear preview](../../docs/assets/create.webp)

## Use a recording

Start with **My footage**. Import video, audio, images, an OBJ (with its MTL) or a GLB/glTF. **Record** and **Voice-over** open the recorder and return to the brief after recording. Tick the sources to use. Choose one soundtrack. Selecting Silent mutes the picture clips as well. Check the duration against the length of the source. The editor may repeat a short picture or truncate a long voice track. Review the warning and adjust the edit before export.

- To combine real footage and animated inserts, choose the mechanism under **Visuals**. Replace individual shots on the storyboard. A gear, spring or slider–crank is generated from parameters. For other machines provide a video, still, OBJ or GLB.
- For specific wording, open **Use your own script** and enter one short line per shot. Use up to 24 lines, at most 128 characters each. Lines initially receive equal time. A script supplies titles, not generated speech.
- Select **Trim pauses** to keep detected speech with breathing room. If no speech is found the original audio stays intact. A video linked to its own narration follows the audio cuts. New captures also retain the relationship between a mic, camera and shared screen. Unrelated B-roll is ranked separately.
- **Transcribe** offers [English (47 MB) and Tamil (149 MB) speech packs](../transcription/). First use downloads the pack when you build the storyboard. You can install it from disk in Studio’s Transcribe dialog first. Review the transcript below the shots, correct words or clear a line. Untick scene captions if you want just the transcript. Review technical terms and cut boundaries carefully.

![Storyboard with timings, captions and motion settings](../../docs/assets/storyboard.webp)

## What happens locally

The default planner classifies English briefs against a small mechanism vocabulary and uses editable templates. It parses duration, formats, selected camera directions, two gear counts from 12 to 96, integer reductions from 2:1 to 6:1 and spring turn counts from 1 to 18. Gear geometry, shaft spacing and rotation follow the specified ratio. The geometry is illustrative. Use engineering software to check fit or manufacture a gear.

The [frame sampler](../../docs/studio/analyze.js) measures motion, detail, exposure and scene changes. It uses speech activity and a [Blood WebAssembly scorer](README.md) to suggest shot starts. The editor chooses a crop from image detail for each aspect ratio. A strong background edge can attract the crop. Review every vertical shot. A ranking score does not identify people or diagnose machines.

An optional [browser Prompt API](https://developer.chrome.com/docs/ai/prompt-api) step appears only if a compatible local language model reports itself available. When enabled it can suggest copy and camera motion. With image support it can also select among up to six sampled images. Your own script takes priority. Incomplete responses leave the local draft in place. No remote LLM endpoint, API key or media upload is used. The interface, browser codecs, optional language model and Vosk recognizer are separate from Blood.

One active project and the edit immediately preceding a generated draft are kept in this browser when autosave succeeds. **Undo** reverses an applied draft in the current session. **File → Restore previous edit** works across reloads. Another applied draft replaces the restore point. **New project**, replacing a project with an example or clearing site data removes that history. Keep source files separately.

## Production checks

On 27 December 2026 in headless Chromium on shared Linux with the CPU renderer, a 16-second scripted gear explainer exported via **Both** with Blood compression. The sample is silent. Both files passed full independent decoding. The times cover rendering each view and exclude the subsequent browser downloads. They do not measure Apple Silicon performance.

| Output | Frames | Render time | Bytes |
| --- | ---: | ---: | ---: |
| 1920 × 1080 | 480 | 50.72 s | 36,958,189 |
| 1080 × 1920 | 480 | 76.59 s | 37,006,027 |

A second test used a three-second video with a separate WAV. Both 360p exports decoded 90 frames and 144,000 stereo sample frames. Pulses at 0.5, 1.5 and 2.5 seconds landed on the expected samples. A separate Chromium run imported an 11-second reference recording, recognized its 22 words in four cues, corrected one line and reopened the edit. Recognition and review loading took 46.92 seconds with mirrored pack files. The optional language model path was checked with test doubles only. No installed browser language model was available on this host.

### Reproduce

Use Node 24, Python Playwright, Chromium and the independent test tools FFprobe and FFmpeg. Run from the repository root. The application does not use either external decoder to render.

```sh
export CHROMIUM=/path/to/chromium
out="$(mktemp -d)"
node --test web/tests/*.mjs web/director/check.mjs web/transcription/check.mjs tests/web/capture_clock.mjs
python web/tests/creator.py "$out"
python web/tests/director_media.py "$out"
python web/tests/creator_export.py "$out"
python web/tests/pair.py "$out"
python web/tests/creator_speech.py /path/to/verified-speech-fixtures
```

The speech fixtures are listed in the [transcription guide](../transcription/README.md). See the [porting notes](README.md) for the Blood Anything scan, version limits and JavaScript comparison.
