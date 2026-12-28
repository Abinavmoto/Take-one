# Local motion tracking

In the Studio, select a video clip and choose **Track subject**. Click a distinctive detail or drag a box on the first source frame. Alternatively, leave **Auto target** selected. Choose **Track clip**, check the sample count, adjust **Follow zoom** and choose **Done**. **Split at …** applies suggested scene boundaries to this clip only. Review those positions before export. **Clear tracking** restores the previous fill or fit choice. These edits participate in Undo.

## Implementation

- [Covryn source at ce747db4](https://github.com/Abinavmoto/Covryn/blob/ce747db498fa3a0000bd3a4bc25974b6de87527c/src/tracking.rs) supplies the video preset, birth filter, process covariance, overlap score and confidence gates ported in [covryn.blood](src/covryn.blood). The [MIT notice](COVRYN-LICENSE.txt) applies. Take One specializes this logic to one target and one detection per sample. The covariance shared by both spatial axes reduces to one symmetric 2×2 matrix and one size variance. There is no assignment problem between competing identities.
- [pixels.blood](src/pixels.blood) provides the local measurements. It compares luminance histograms, luminance and chromatic differences between frames, scores motion and edges on an 8×6 grid, and matches an 11×11 sample of the previous reliable patch near the predicted center. Patch search and the Covryn filter run in the bundled Blood WebAssembly module. No model weights or tracking service are required.
- [tracking.js](../../docs/studio/tracking.js) reads local browser frames with the video pool or an independent HTML video decoder. When the pool cannot decode the file, the reader plays the clip forward instead of seeking every sample, and reuses one analysis buffer. The canvas downsamples each sample to 192 pixels on the long side, with a 48-pixel minimum on the short side. Shot changes combine the kernel flag with colour-histogram distance, a downscaled-frame difference, edge change and the share of tiles that moved. A boxed track that was matching and then collapses across a layout jump is also treated as a cut. Returned times are absolute 30 fps source frames. Coordinates are normalized box centers, widths and heights. Analysis covers both endpoints and normally samples every 6 frames, increasing the stride on longer clips to limit analysis to 301 samples.
- [track-panel.js](../../docs/studio/track-panel.js) handles region selection, progress, cancellation and editing. The result lists sample counts, a strip of tracked, lost and cut samples, and the source times of those segments. Hard cuts reset automatic selection and end manually seeded tracks. After a manual cut the panel asks you to split the clip and pick the target again. Manual mode keeps an immutable copy of the first patch. After loss, it searches near the last reliable match and can restart an expired filter if the original patch scores at least 0.80. Zero confidence indicates a missing observation. The output is ordinary editable project data. Renderers should avoid interpolation over cuts and missing points.

**Limits.** The finder follows a visual pattern of fixed dimensions. It cannot identify a person by name or recognize a specific kind of machine. A fast pan, repeated pattern, large change in apparent size or long occlusion can lose the subject. For a difficult shot, split the clip and pick the region again. Confidence is a similarity score. A high score does not guarantee correct identity. A cut marks the first sampled frame of a likely new scene. Flashes and rapid camera motion can cause false positives.

## Rebuild and check

From the repository root, use Blood 0.0.23 with the WASM target available. The checked-in binary can be tested without a compiler. The browser smoke test records its own tiny local fixture using Chromium and requires Python Playwright.

```sh
web/tracking/build.sh
node --test web/tracking/kernel.test.mjs
CHROMIUM=/path/to/chromium python3 web/tracking/smoke.py
```

The deterministic unit tests check the filter against calculated state values, overlap gates, reactivation, automatic and manual targeting, reacquisition after occlusion, an identical distractor, loss at a scene change and invalid inputs. The browser test covers a nonzero clip offset, pointer selection, zoom, clear, the seek fallback, scene splitting and cancellation. These fixture checks do not measure real-world detection accuracy.
