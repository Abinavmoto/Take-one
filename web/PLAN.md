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
