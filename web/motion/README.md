# Bloodshot overlays

Open **Motion graphics** and choose an overlay. Click the preview to place a callout, or click twice for the endpoints of a dimension. Enter the dimension manually. A callout can follow an existing Covryn track on the underlying picture. The preview in the designer shows the manual fallback position. Review tracking on the main timeline.

For a chart, use one label and signed value per line, separated by a comma. A flow diagram uses one component per line. The code graphic displays text with simple syntax highlighting and never evaluates the snippet. Select **Signature** to save a name, subtitle and accent locally for future projects.

To label part of a 3D model, select its 3D clip and use **Part callouts** in the inspector. Choose a part by name, or select **Pick on preview** and click the part. **Add callout** places a four-second callout on a Motion track. Its leader line follows the part's centre through orbit, keyframes and export. The label stays at the chosen distance from the part and by default turns away from the model as the camera moves. The callout stays on screen for the whole clip. When other parts cover the anchor, the leader aims at the nearest visible point, the label stays readable at reduced opacity, and the inspector says the anchor is hidden behind the model at this angle. OBJ object and group names (`o`, `g`), glTF node or mesh names, and the part names of designed assemblies become the part list. Import an OBJ together with its MTL, or a GLB, to keep the model's original colors. The inspector **Colors** control can switch a colored mesh back to the clip accent. A callout draws only where a 3D clip below it has the named part.

New overlays last four seconds. Place the playhead on a cut for a 24-frame wipe or dip. Edit the graphic in the inspector, or move, split or trim the overlay like other text clips. A transition covers a cut on the underlying picture. It does not move the picture clips.

## Local checks

Use Blood 0.0.23, Node 22+ and optionally Playwright with Chromium. Run from the project root.

```sh
web/motion/build.sh
node web/motion/test.mjs
CHROMIUM=/path/to/chromium python web/motion/browser.py
```

Set `RANGE_MEDIA` to a local video with sound at 20–21.5 seconds to include the audio extraction and cancellation tests. Run the studio on localhost or HTTPS. The browser plays the selected section into a silent Web Audio graph at normal speed. The WAV has exactly 1,600 samples per timeline frame at 48 kHz. The first sample depends on device latency. Keep the tab active. The maximum selection is five minutes.

## Rendering

`motion_pose` takes a source frame, span and up to 64 items. Its output holds opacity, rise, trace, pulse, wipe progress, dip opacity and normalized time, followed at index 16 by triples for reveal, chart X and signal progress. `motion_chart` replaces the third value in each triple with signed chart Y and puts the zero baseline in slot 8. `motion_leader` uses slots 8–14 for callout and dimension geometry. All three run in the same zero-import WebAssembly instance. The browser supplies canvas paths, fonts, the editing controls and video playback.
