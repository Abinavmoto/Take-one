# Take One • browser studio

## Goal

Make a short engineering film on a laptop, from recording to a playable MP4, without uploading the project. Keep Apple's installer and the browser editor independent. Start with one shot of a moving mechanism and two aspect ratios. Evaluate each step using an actual exported movie.

## Work in parallel

1. **Ingest.** Ask for screen, camera and mic access only after Record. Keep separate tracks and offsets. Stop streams on cancellation, permission denial and errors. Accept local image, video and audio files.
2. **Edit.** Use one frame clock for seeking, playback, trim, split and export. Store source offsets and never change source files. Support independent picture, overlay, caption and sound tracks. Persist the project locally, include undo and keep a blank project available.
3. **Graphics.** Animate a configurable crank mechanism and user OBJ meshes. Share the model, orbit, zoom, colors, caption layout and grading between preview and export. Use real 3D geometry and independent keyframes.
4. **Assist.** Analyze speech on device. Show proposed keep ranges and duration before shortening a timeline. Apply the same edits to all synchronized clips in a single undo operation. Handle no speech without silently deleting work.
5. **Encode.** Run Blood WebAssembly in a worker. Isolate frame buffering, predict output size, respect cancellation, and stream to disk where available. Validate the 1080p result by decoding independently. Make any alternative browser encoder explicit.
6. **Ship.** Test the UI at laptop and mobile sizes. Run known input files through the production paths. Check orientation, synchronization, frame count, decode integrity, file size, export wall time and CPU-only test environment. Publish measured limitations with results.

## Boundaries

Desktop browsers are the production target. Device access requires a secure context and user permission. Browser APIs handle devices, media import, GPU presentation, file access and the UI. The Blood codec path must not invoke FFmpeg, Cairo or a cloud encoder. A production editing suite and a general-purpose 3D authoring application cover much more than this workflow. No parity claim follows from passing it.

## Engineering video milestone

| Workstream | What ships in the browser | Evidence | Next acceptance test |
| --- | --- | --- | --- |
| Capture | Timestamped PCM, gap warnings, audio-clock preview and recording fallback | [Clock and dropout checks](audio/README.md) | Record a physical screen, camera and mic for ten minutes on Apple Silicon. Confirm start, middle and end claps visually and audibly. Require zero dropouts and less than one frame of offset. |
| GPU | Two-pass WebGPU shading, WebGL 2 and CPU fallback | [Software adapter test](audio/GRAPHICS.md) | Compare five identical exports on an actual GPU with a CPU baseline and check thermals, presentation and device loss. |
| Encoding | Predictive Blood AVC, original Exact YUV, browser Compact and buffered file output | [Full minute](RESULTS.md) | Repeat on handheld, noisy factory video and a detailed screen recording. Check file size, fine text, playback compatibility and real-time factor. |
| Speech | Optional local English and Tamil recognition, click-to-review captions, SRT and pause removal | [Recognition, limits and setup](transcription/README.md) | Measure word error and cue timing against consented examples with accents, technical terms, motor noise and mixed languages. |
| Modelling | Dimensional parts, profile tools, patterns, per-part motion, exploded views and OBJ export | [Illustrated gear lesson](design/README.md) | Test an unfamiliar assembly from sketch through a 9:16 final cut. Check selection, framing, materials and motion after a trim and reload. |

The lowest-risk way to compare computers is **File → Run 1080p benchmark**. Keep the same encoder, browser version, file destination type and power mode. Save the JSON report for each run. Capture, transcription and model loading have separate tests.


## Footage and graphics

[Shorts](cuts/) combines timed interview selection, optional filler and silence cuts, screen and camera layers, separate mic offsets, motion captions, a visual grade, B-roll scoring and paired delivery. [Covryn](tracking/) supplies the single-target filter for shot review, tracking arrows and reframing. [Motion graphics](motion/) adds editable callouts, dimensions, charts, code, diagrams and signatures. The next field checks should cover a full-length talk with an accurate transcript, an actual separate-camera take, noisy Tamil and English factory speech, rapid motion and occlusion, and a repeat on Apple Silicon.
