# Matched native rendering benchmark

Both renderers draw the same 60-second 1920×1080, 30fps animation with 24 animated bars, solid panels and a moving marker. The program generates all 1,800 frames, encodes H.264 and writes MP4. No audio, browser, GPU, external footage or private input is used. This is deliberately a simple 2D graphics workload, not a timeline editor, 3D engine or camera-video benchmark.

## Results · 29 December 2026 (IST)

Shared Linux x86-64 AMD EPYC 9V74, nine visible CPUs; Blood 0.0.23 on Take One and 0.0.19 on Scar at [0ceb18a](https://github.com/OxFrancesco/scar/commit/0ceb18a1d53da0a4cc0bb6bebe21515fe48d23ac). Clang 19.1.7. Three randomized alternating runs per condition; prebuilt binaries; wall time includes output creation but excludes build. FFprobe verified codec, resolution, 30fps, 60s duration and 1,800 frames for every output. FFmpeg decoded all pictures for SSIM.

| Mode | Median seconds | Render fps | Output MB | Sampled peak tree RSS (median MB) |
|---|---:|---:|---:|---:|
| Take One native parallel, exact YUV | **2.057** | 875.1 | 38.48 | 117.65 |
| Take One native serial, exact YUV | 3.318 | 542.5 | 38.48 | 122.25 |
| Scar native x264 CRF 0 (lossless) | 6.022 | 298.9 | 3.26 | 394.63 |
| Scar native x264 CRF 14 | 6.348 | 283.6 | 0.71 | 550.86 |

Take One was 2.93× faster than Scar lossless on this fixture (3.09× versus CRF 14); parallel runs were 1.61× faster than our serial runs. SSIM relative to Take One was 1.000000 for Scar CRF 0 (rounded) and 0.999953 for Scar CRF 14. The serial and parallel Take One files were byte-identical. **Scar's compression is much better:** its lossless output is about 11.8× smaller. We do not claim identical algorithms, file size, H.264 profile or bit-for-bit decoded pixels from SSIM.

RSS is the sum of process-tree resident memory sampled every 20ms; shared pages can be counted more than once. A shared machine and only three runs limit generalization. The [raw results](matched-results.json) preserve each timing and size. This is not a replication of Scar's own Remotion benchmark, and the scene does not demonstrate that Take One exports every project faster.

## Reproduce

Use a disposable Linux checkout, Blood 0.0.23, Clang 19, FFmpeg, FFprobe, Python 3 and psutil. Review the other repository's setup script before running it; it installs dependencies. Scar's engine uses FFmpeg libraries; the Take One renderer itself does not. The following assumes the pinned Scar checkout is already set up with Blood 0.0.19 per its [setup guide](https://github.com/OxFrancesco/scar/tree/0ceb18a1d53da0a4cc0bb6bebe21515fe48d23ac).

1. Build Take One: BLOOD=/absolute/path/to/blood bash portable/build.sh --test.
2. In a disposable checkout of Scar at the pinned commit, add bench/take-one/main.blood from [scar_scene.blood](scar_scene.blood) and create bench/take-one/package.blood with contents:

   ~~~
   Package { name:"takeonebench", entry:"takeonebench.main", deps:[Dep {name:"scar",allow_ffi:true}] }
   ~~~

   Append "bench/take-one" to the existing workspace members. Build with Blood 0.0.19:

   ~~~sh
   blood build takeonebench.main -o /absolute/path/to/scar-takeonebench
   ~~~

3. Run from Take One with no interactive editor or other jobs running:

   ~~~sh
   python3 portable/bench/compare.py --takeone studio/target/take-one-render \
     --scar /absolute/path/to/scar-takeonebench --runs 3 --out results.json
   ~~~

## Native engineering demo and incremental cache

Separate workload, not compared to Scar: the portable slider-crank animation with three caption intervals and twelve timing pulses, 60s wide 1080p30, exact H.264 + ALAC. One run each, in order, on the same shared host:

| Condition | Seconds | Rendered / reused frames |
|---|---:|---:|
| Empty cache | 6.651 | 1800 / 0 |
| Unchanged export | 1.433 | 0 / 1800 |
| One-second caption changed | 1.468 | 30 / 1770 |
| Same changed caption, cache disabled | 5.780 | 1800 / 0 |

The complete movie decoded; all original PCM samples matched exactly; unchanged and modified cached/fresh pairs were byte-identical. The exact movie is around 469 MB, so this is not yet a practical upload encoding mode for busy videos. The [raw gear results](gear-results.json) include stream descriptors and digests. See [native CLI usage](../README.md). Browser/Apple media APIs, footage import, multitrack, CAD rendering and browser performance are not exercised by this portable scene.

To reproduce this second fixture independently:

~~~sh
python3 portable/bench/gear.py --takeone studio/target/take-one-render --out gear-results.json
~~~


## Optional native compression · 29 December 2026

Three alternating cold runs for each mode on the same synthetic bars and slider-crank scenes. The compressed H.264 path uses Blood's reconstructed reference prediction; exact mode is unchanged. All 1,800 frames independently decoded. Repeated files within each mode matched byte-for-byte; slider PCM matched exactly.

| Scene | Exact size / median time | Compressed size / median time | Reduction | PSNR / SSIM |
|---|---:|---:|---:|---:|
| Bars | 38.48 MB / 4.019 s | 14.42 MB / 6.552 s | 62.5% | 64.15 dB / 0.999798 |
| Slider-crank | 469.46 MB / 14.829 s | 138.54 MB / 14.559 s | 70.5% | 54.40 dB / 0.998124 |

Shared CPU load varied across runs, including concurrent development tests. This establishes a size and measured quality tradeoff, not a compression throughput advantage over exact. These files remain relatively large for conventional social delivery. Raw per-run timings and digests: [compression-results.json](compression-results.json).

~~~sh
python3 portable/bench/compression.py --takeone studio/target/take-one-render --runs 3 --out compression-results.json
~~~

Browser and native compression share the same Blood AVC source. The shipped browser module also passed its existing independent predictive-quality fixtures; no codec source or WASM binary change was needed.


## Actual imported-timeline Studio export · 29 December 2026

Separate end-to-end workload: two original procedural VP9 video tracks (one used as an inset), a one-second caption, and six stereo WAV timing pulses. The browser imports the videos and composes the actual timeline at 1920×1080, 30fps. Every resulting 180-frame MP4 decoded independently, exact PCM matched the WAV, and the exact native and browser video had identical decoded YUV samples (infinite PSNR). One cold observation per mode and one warm/edit observation on a shared CPU host; elapsed wall time includes downloadable file creation, not independent verification.

| Studio export | Wall seconds | MP4 size | Native cached frames |
|---|---:|---:|---:|
| Browser Exact | **10.78** | 35.24 MB | — |
| Browser Compressed | **5.67** | 4.49 MB | — |
| Native Exact, cold | 20.78 | 36.99 MB | 0 |
| Native Compressed, cold | 33.34 | 8.32 MB | 0 |
| Native Compressed, unchanged | 18.36 | 8.32 MB | **180/180** |
| Native Compressed, changed caption | 23.75 | 8.32 MB | **132/180** |
| Browser Exact, changed caption | 10.75 | 35.24 MB | — |

Native Compressed decoded PSNR/SSIM versus the same Browser Exact reference were 57.40 dB / 0.998958; its unchanged MP4 was byte-identical. Browser Compressed was 55.67 dB / 0.998340. The unchanged native edit uploaded just 384 bytes of SHA-256 digests instead of 1,492,992,000 raw RGBA bytes (encoded responses are not included). The caption edit uploaded 398,131,584 input bytes and rendered only the affected AVC groups, reusing the other 132 frames. The browser must still compose and hash the timeline.

The native Studio export is **not faster than the browser on this fixture**. Loopback transfer, composition, group hashing, and frequent keyframes remain costly. Smaller native standalone files and the earlier 2.06-second graphics benchmark are separate facts, not full-editor speed claims. Compact remains the default; native is opt-in and experimental. This is a generated input file, not a physical camera or a production footage claim.

Reproduce (test dependencies: Python Pillow, Playwright, Chromium, FFmpeg and FFprobe; no external media):

~~~sh
CHROMIUM=/path/to/chromium python3 portable/bench/workspace.py   --native-encoder studio/target/take-one-studio-avc --seconds 6 --size 1080   --out workspace-results.json
~~~

[Raw per-mode timings, quality and transfer/cache evidence](workspace-results.json) · [Native Studio documentation](../../docs/studio/NATIVE.md)
