# Build and film a drive gear

[Open Design 3D](https://abinavmoto.github.io/Take-one/docs/studio/?design=1) · [Explore the finished minute](https://abinavmoto.github.io/Take-one/docs/studio/?lesson=gear&frame=1125) · [Benchmark](../RESULTS.md)

Use a desktop browser. Both links respect the project saved in this browser. There is one autosave slot. To try the lesson while keeping an existing edit, open the lesson in a private window. To replace your project, choose **File → Load 60 s gear example** and confirm. The lesson contains twelve editable shots of five seconds each. The downloadable test renders add timing clicks for measurement.

## 1. Set up the shot

For a new design, open **Design 3D**. The direct design link starts with a blank timeline on first use. From an existing edit, move the playhead to where the new shot should begin. The left column lists parts, the centre shows the assembled view, and the right column holds the selected part’s dimensions and finish.

![Drive gear, assembly tree and dimension controls](../../docs/assets/design.webp)

Start with **Drive gear**. Drag the view to orbit, scroll to zoom and try **Front**, **Side** and **3D**. Select **Toothed rim**, set **Teeth** to 36, then select **Fasteners** and set **Copies** to 8 and **Array radius** to 32 mm. That gives a 64 mm bolt circle with a fastener every 45°. Keep the socket group’s copy count and radius matched. Give the web a contrasting finish so it reads clearly in motion.

Use **Isolate** to check a part up close. It changes the preview only. The visibility control in the parts list affects the assembled output. **Save OBJ** exports the visible base geometry in millimetres. Keep the editable project for part parameters, camera motion, materials and timing.

## 2. Make a part from a sketch

![Turning a custom section around the shaft axis](../../docs/assets/sketch.webp)

For a bushing, add **Revolve**. Each handle sets the distance from the shaft axis and an axial position. Drag handles or enter dimensions. For example, four points at (10, −12), (18, −12), (18, 12) and (10, 12) in millimetres form a sleeve with a 20 mm bore, 36 mm outside diameter and 24 mm length. Add two points near an outer corner for a chamfer. Keep the section closed without crossing edges.

For a bracket, use **Extrude** to draw a convex XY outline and give it length along Z. A spring has its own controls for turns, length and wire radius. New parts begin at the origin. Use the position and rotation controls before making copies. Use **Undo** inside the designer to revert a change.

## 3. Animate and edit

1. To show how the gear comes apart, choose **Explode**. The preset gives each group an axial travel. Edit **Explode Z** per group, using positive and negative values to send parts in opposite directions.
2. For rotation, set **Spin** in turns per second. At 0.25 a part completes one turn in four seconds. Use matching rates on parts that should move together. A circular pattern turns as one group about the assembly axis.
3. Set **Clip length** to 8 seconds and choose **Add to timeline**. The first and last frames have camera keys. With **Explode** enabled the view moves from assembled to separated.
4. Select the clip and move the playhead to four seconds. Adjust the zoom, tilt or **Explode** slider in the inspector to insert an intermediate key. Press **Space** to preview. Drag edges to trim or press **S** to split. A trim keeps the original animation time.
5. To revise dimensions, select the clip and choose **Edit 3D design**. **Apply changes** updates that clip. Tick **Use this view at playhead** to also apply the camera and separation at that time.

![The 60-second example with dimension labels, captions and twelve editable 3D shots](../../docs/assets/lesson.webp)

## 4. Narrate, caption and deliver

- Use **File → Record voice-over** or import an audio file. Select the narration, choose **Transcribe** and load the optional [English speech pack](../transcription/). Review technical words and numbers before adding captions. Listen to edits around boundaries. Clipping part of a word can change the transcript.
- Select **Auto edit** to review pauses. Only apply cuts that preserve the intended motion and speech. Check caption timing, then choose the words to highlight in the text inspector.
- Export a 16:9 master. For a second version, switch to **9:16**, press **G** for guides and reframe each shot. Verify edge labels and subtitles before exporting again.
- Choose **Export → 1080p → Blood · Compressed H.264 → Render MP4**. For smaller files try **Compact**. Confirm your editor or social platform accepts the audio codec. **File → Download subtitles** saves a separate SRT.

## Implementation and scope

The [Blood source](src/solid.blood) builds surface grids, swept helix sections, circular repetitions and rotations. The browser [mesh adapter](../../docs/studio/solid.js) validates sketches, shares cap centres, triangulates the grid and packs groups for [WebGPU, WebGL or CPU rendering](../audio/GRAPHICS.md). A change to the camera does not regenerate a part. The timeline stores editable parameters separately from the generated mesh.

The workflow follows the [profile rotation principle described in Blender’s Spin manual](https://docs.blender.org/manual/en/latest/modeling/meshes/tools/spin.html). The implementation is independent. [Blood’s WebAssembly target](https://github.com/anomalyco/blood/blob/dev/docs/targets.md) allows the same local code to generate positions without a modelling service.

The editor limits a design to 40 parts, 48 instances per part, seven different moving groups plus static geometry, and 100,000 vertices or triangles. The gear teeth are schematic. The tool is for explanatory animation. It has no involute tooth solver, fit or collision check, Boolean solid operations, rigging, or sculpting. Validate dimensions separately for manufacturing.

## Reproduce

Use Blood 0.0.23 with the wasm32 linker available. Run from the repository root. The UI test requires Python Playwright and Chromium.

```sh
web/design/build.sh
node --test web/tests/solid.mjs
CHROMIUM=/path/to/chromium python web/tests/design.py /tmp/take-one-design
```
