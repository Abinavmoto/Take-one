# Browser production checks

Tested 27 December 2026 on shared Linux x86-64 with Chromium 158.0.8127.0, GPU acceleration disabled. The editor ran from localhost. All movie encoding, assembly and speech processing ran locally. FFprobe and FFmpeg were independent test tools for inspecting streams, decoding frames and comparing samples. They are absent from the studio runtime.

## Online review, creator recording and delivery · 28 December 2026

The three added engines were compiled from Blood 0.0.23 with Clang and LLD 19 for browser WebAssembly. Rebuilding each module produced a byte-for-byte match. The combined Node suite passed 134 checks. Browser tests ran in Chromium on shared Linux x86-64 with synthetic inputs. FFmpeg and FFprobe are independent test tools. The runtime uses browser devices, storage and network bindings and the existing speech packs.

| Check | Observed result |
| --- | --- |
| Preview and privacy | A loopback test used a redacted technical answer and unrelated private text. Nothing left the browser on selection, editing, model change, closing the preview or a stale approval. After approval the POST body exactly matched the preview. The receiver saw no cookie, referrer, file name, excluded line or original redacted value. The simulated relay received six separate approved POSTs across the suite. Zero external requests. |
| Proposals | The user could compare the original and proposed answer, reject, or choose the expanded range. A redirected response, omitted or invented line, unknown action, stale selection, cancelled reply, duplicate keys and ticket replay were refused. Reload discarded an unsent request. A separate local edit used the original words, saved and supported undo and redo. |
| Timestamped input | A Chromium audio track generator supplied 3,000 packets covering 30 seconds at 48 kHz. All 1,440,000 mono samples matched, including the final marker after an immediate stop. A 180 ms UI stall produced no gap, overlap, offset or tail. The generator was paced and used media timestamps. This is not a real-time hardware measurement. |
| Replacement audio | A one-second test recording had a 300 ms gap. The UI rejected short, mismatched and invalid files. Relinking a clean WAV retained video, source offsets, split positions and gain through undo, redo and reload. Independent decoding of the Blood MP4 matched all 48,000 expected samples in each channel. |
| Creator | Separate synthetic screen, camera and microphone sources used an inset two frames late and a mic three frames early. The UI showed uncovered time. The offsets survived saving and reopening. Decoding both 12-frame views confirmed the intended mic pulse and first inset frame. |
| Queue integrity | Five six-frame drafts were tested in wide and vertical layouts. After interrupting job two the queue rendered nine movies on resume. A same-size damaged movie, changed draft, damaged SRT and missing JSON exercised repair and stale approval rejection. Three movies needed rendering again. Six unaffected sets retained their timestamps. An unrelated file survived. |
| Independent decoding | At 360p and again at 1080p the two creator files and ten batch files all decoded as H.264 with ALAC. Maximum audio marker displacement rounded to the nearest frame was zero at 30 fps. A separate two-hour sparse source test in the interview UI measured 7.04 ms on ten 360p outputs. |

**Live microphone limitation.** The fake Chromium microphone sometimes failed to deliver a continuous stream, including when recorded alone. During one highly loaded 16.2 s combined take the incoming timestamps showed 9.63 s of missing time. The review warning persisted on reload. Parallel recording paths did not supply additional audio markers in the [capture comparison](audio/capture/README.md). Missing timestamps are not a count of lost words. The clock preserves alignment with silence where input is absent. Keep an independent recording of important sessions.

**Release limits.** No external model received transcript text. The local test checks consent and the service contract. Model quality, provider retention, billing, physical mic behavior, Apple Silicon performance, and ten full-length 30–60 s exports from a real interview remain unverified.

### Repeat the phase 2 and 3 checks

Use the [setup and rebuild guide](review/README.md), Node, Python 3, Playwright, NumPy, Chromium, FFmpeg and FFprobe. Run browser jobs separately. Supply the local test video and two-hour test fixture described below.

```sh
node --test --test-concurrency=1 web/tests/groups.mjs web/tests/edit.mjs web/tests/solid.mjs web/tests/director.mjs web/tests/analyze.mjs web/cuts/*.test.mjs web/cuts/check.mjs web/transcription/*.test.mjs web/transcription/check.mjs web/tracking/kernel.test.mjs web/motion/test.mjs tests/web/capture_clock.mjs web/delivery/test.mjs web/review/check.mjs
python3 web/review/browser.py "$tmp/two.webm"
python3 tests/web/audio_packets.py
python3 tests/web/audio_recovery.py
python3 tests/web/audio_studio.py
python3 web/tests/interview_audio.py
python3 web/delivery/browser.py
DELIVERY_SHORT=1080 DELIVERY_FRAMES=6 python3 web/delivery/browser.py
INTERVIEW_SIZE=360 python3 web/tests/interview.py "$tmp/two.webm"
```

Use `DELIVERY_FRAMES=900` for a much longer synthetic stress run with 30-second batch items. A real editorial benchmark also needs a recording, independent review of speaker meaning and actual target players.

## Unified workspace · 28 December 2026

The [workspace guide](WORKSPACE.md) covers the local browser build. Tests ran on a shared Linux x86-64 host in Chromium 158 with GPU acceleration disabled. The 106 editing and media checks plus six capture-clock checks include grouping, source protection, Blood scoring, transcription filtering and timing. Browser checks used local test media. Stage timings on this shared host are unsuitable for estimating interactive speed on a Mac.

| Check | Evidence |
| --- | --- |
| Resume from the UI | Real local English recognition stopped after the first 120 s of a 128 s generated WebM. Reload, relink and resume completed coverage. A correction remained searchable after a warm reload. The test blocked external requests. |
| Interview choices | A two-hour sparse WebM with nine supplied SRT lines crossed the one-hour boundary. The same range was kept in one theme and passed in the other. Five named drafts survived reload. A mismatched file was rejected and the correct source relinked. All five drafts were edited separately. Restoring the first draft reset export review and retained the later revision. A reload recovered all five edits and the independent sixth alternative. |
| Projects | A legacy edit migrated. After 23 changes, 20 automatic versions and a named version remained. Restoring a version and opening a separate copy shared one stored file. An offline-link test used a tiny OBJ with a forced missing-media descriptor. A simultaneous stale tab could keep a copy without overwriting the newer project head. |
| Editing | A real video clip retained selection and time through workspace changes. Keeping an in/out range preserved the original source offset. Undo/redo, primary correction, preview bypass, mobile navigation and project history were exercised. |
| Grouping and framing | Linked drag, split, duplicate, removal, ripple, ungroup, history and reload ran through the UI. Two 27-frame Blood renders had distinct framing in wide and vertical outputs. |
| Mixer | Two generated stereo sources exercised waveform display, live fader, mute, solo, split volume, undo and reopen. The independent FFmpeg decode checked all 192,000 frames per channel in the Blood MP4. The isolated channel was silent. The other channel followed −6 dB track gain and a clip-level change at sample 96,000 within one signed 16-bit unit. |
| Batch recovery | Five six-frame drafts rendered in both orientations at 360p. The test stopped the queue during the second file and resumed without rewriting the first. All ten MP4s decoded independently. The measured audio displacement was 7.04 ms, within one frame at 30 fps. |
| Live recording | Simulated screen, camera and mic tracks reopened together. In the packaged build a 5.6 s take at reduced load showed no warning. The next 10.4 s HD take reported 4.51 s of missing mic audio. The live warning identified Voice and the saved warning opened the affected clip after reload. An earlier reduced-load test also had gaps. |

**Recording limitation.** In a separate instrumented 7.61 s take the browser delivered 436 microphone packets with 209,280 samples per channel at 48 kHz, or 4.36 s of input. The clock inserts silence at missing timestamps. Reducing the video resolution cannot guarantee continuous sound. For an important session, record a separate WAV and listen back before export.

### Reproduce the additional checks

Run at the repository root with the Chromium, Playwright, NumPy, FFmpeg and local English fixtures described below. Use a short, browser-readable video with audio for `short.webm`. Run browser tests one at a time on a shared CPU. The tests create disposable browser profiles.

```sh
node --test tests/web/capture_clock.mjs web/tests/groups.mjs web/cuts/interview-versions.test.mjs
python3 web/tests/workspace.py short.webm
python3 web/tests/project_store.py
python3 web/tests/groups.py
python3 web/tests/mixer.py
python3 tests/web/sync_tracks.py
python3 tests/web/audio_studio.py
LOW_LOAD=1 python3 tests/web/audio_studio.py
python3 web/tests/index_resume.py "$speech"
python3 web/tests/interview_versions.py "$tmp/two.webm"
INTERVIEW_SIZE=360 python3 web/tests/interview.py "$tmp/two.webm"
```

The long source fixture proves timing and persistence. It does not establish ranking accuracy on a complete conversation. The tests do not establish physical microphone latency, Apple Silicon performance, Safari support or sustained 1080p dual-view production throughput. No online editing provider was connected.

## Studio repair checks · 28 December 2026

These checks used Chromium 158 on a shared Linux CPU with GPU acceleration disabled. The video and subtitle fixtures are synthetic. A short English reference recording tests the real pinned speech model. No complete interview or physical camera is included.

| Workflow | Result |
| --- | --- |
| Editor entry and recovery | The header, history actions and save status fit at 15 widths from 320 to 1360 CSS pixels. A combined video and SRT import opened the index without replacing the timeline. Reopening the local index and linking the original restored the post-hour caption. |
| Range audio | A restored 3,616-second source yielded four English caption cues over the 11-second source interval crossing minute 60. The test checked word content, source offset, cue bounds and audible playback. The Blood pause detector ran on a separate generated signal. The multi-clip caption check uses a test double to isolate timing. |
| Output levels | Two Blood H.264/ALAC renders of a 15-frame excerpt starting at 01:00:01.500 were independently decoded with FFmpeg. After setting Volume to 0.5 and reopening the project, every sample was within one 16-bit integer unit of half its original level. No external requests were observed in this workflow. |
| Context | A synthetic phrase at 20–25 s flagged a preceding question and a following condition. Including both expanded the range to 15–30 s. A boundary change invalidated the previous acknowledgement. Manual review is still needed for meaning and attribution. |
| Inset | A striped VP8 source exercised Fit, Fill, Covryn tracking and clearing the track. Source-time placement was checked against the preview and a seven-frame Blood MP4 decoded by FFmpeg. |

### Repeat these checks

From the repository root, use the English fixtures and two-hour WebM described below. Set CHROMIUM to the Chromium executable. The context test also accepts a shorter video of at least 35 seconds. The launcher scripts were smoke-tested on loopback. Opening them from Finder still needs a Mac check.

```sh
node --test web/tests/groups.mjs web/tests/edit.mjs web/tests/solid.mjs web/tests/director.mjs web/tests/analyze.mjs web/cuts/*.test.mjs web/cuts/check.mjs web/transcription/*.test.mjs web/transcription/check.mjs web/tracking/kernel.test.mjs web/motion/test.mjs
python3 web/tests/studio_foundation.py "$tmp/two.webm"
python3 web/tests/draft_audio.py "$speech"
python3 web/tests/interview_context.py "$tmp/two.webm"
python3 web/tests/inset.py
```

## Local interview indexing · 28 December 2026

[Interview guide](cuts/INTERVIEWS.md) · Linux x86-64 shared host, Chromium 158.0.8127.0, GPU disabled. The two-hour fixture has a static 1080p picture at 1 fps and three inserts of the same approximately 11-second English reference speech. One insert straddles minute 60. The remaining audio is silence. These single runs establish checkpoint coverage and recovery on a long time axis. They cannot predict throughput, recognition quality, or the editorial value of highlights on a two-hour conversation.

| Check | Observed |
| --- | --- |
| Full two-hour WebM with speech pack | 60/60 cores, 56 silent, 66 merged words and one flagged join. Paused after core 1, reloaded and completed the remaining 59. Zero external requests. 96.202 s including the restart and cache check. |
| Warm speech cache | 26.3 ms to verify and reuse all 60 checkpoint rows for the sparse fixture. No recognition calls. File verification and UI startup are separate. |
| Process-tree memory | Two-hour sparse run peaked at 836.62 MiB PSS and 1,106.68 MiB summed RSS over 438 samples. This includes browser startup and the model. Summed RSS double-counts shared pages. |
| Continuous speech control | A separate 120-second clip looping the English reference yielded 241 words in 50.296 s including model initialization and cached reload. Peak 841.06 MiB PSS. This short file used Studio's decoded audio path. |
| Audio reader only | On another two-hour WebM containing one reference insert every 120 seconds, all 60 intervals returned the requested sample counts in 95.943 s. No inference. WebM/Opus and MP4/AAC pulse fixtures were within 55 samples at 48 kHz. Missing packets were reported, verified silence was retained and forced playback fallback worked. |
| Search and ranking | Node 24.24.0, 18,000 synthetic words, 4,500 cues, 30 queries and 30 single-theme rankings. Merge 23.35 ms. Index plus first phrase search 14.43 ms. Warm p95 phrase search 3.49 ms. Median rerank 58.13 ms, p95 138.62 ms. These measurements exclude UI drawing and recognition. |
| Speech recovery | Verified cross-tab writer exclusion and interruption before and after an IndexedDB commit. Padded English fixture had 1 word edit out of 22 per repeat. Padded Tamil fixture had 4 out of 13 per repeat. Check words and seams manually. |
| Editor and export | SRT search found a 45 s answer crossing minute 60. Corrected text and timeline name survived reload. Five separate 0.2 s cuts rendered as 10 Blood H.264/ALAC 1080p movies in both orientations. Interrupted during job 2 and resumed without rewriting job 1. Independent FFmpeg decode and FFprobe checks passed for every movie with six frames each. Cross-correlation against source audio measured 7.04 ms displacement for all ten. |

The queue test used a real browser origin-private directory in place of the system picker. It checks the worker, streaming files, receipts, sidecars and resume logic. The short exports do not measure minute-long batch speed. The audio was compared to decoded source speech, not a physical camera. A real interview, Mac hardware, platform compatibility, and human review of top-five quality are outstanding. For a real editorial benchmark, label answers with surrounding qualifications before viewing the results. Aim for at least four usable suggestions among five per theme with no materially misleading cuts. Sample 15 minutes of speech across the beginning, middle, end, technical vocabulary and speaker changes. Report word errors and missed terminology separately.

### Reproduce the interview checks

Use the [pinned speech fixtures](transcription/README.md), Python Playwright, NumPy, Linux psutil for memory sampling, FFmpeg with VP9, H.264, AAC and Opus, FFprobe, Node 24 and Chromium. Use an empty temporary directory. The synthetic subtitle text tests timing only and does not describe the spoken fixture.

```sh
export CHROMIUM=/path/to/chromium
speech=/path/to/english-fixtures
tmp="$(mktemp -d)"
INTERVIEW_BENCH=1 node --test web/cuts/*.test.mjs web/cuts/check.mjs web/transcription/*.test.mjs web/transcription/check.mjs
python3 web/tests/interview_audio.py
python3 web/tests/interview_speech.py "$speech"
ASR_TAMIL=1 python3 web/tests/interview_speech.py /path/to/tamil-fixtures
sh web/tests/interview_fixture.sh "$speech/jfk.wav" "$tmp/two.webm"
python3 web/tests/interview_memory.py -- python3 web/tests/interview_long.py "$tmp/two.webm" "$speech"
INTERVIEW_SIZE=1080 python3 web/tests/interview.py "$tmp/two.webm"
```

To test another video, pass its path to `interview_long.py`. Omit the fixture directory for audio extraction only. The test expects a local source with a playable audio track. Recognition and manual quality scoring require distinct checks. FFmpeg and FFprobe are used only by the test tooling.

## Real machine footage at 1080p

The test uses **02:00–03:00** of [The Barrett Adding Machine](https://commons.wikimedia.org/wiki/File:The_Barrett_Adding_Machine.webm) by Jaap Scherphuis, listed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Changes include a one-minute excerpt, a tracked 1.08× crop, an animated title, a keypad callout, an end credit and a new encoding. The original has 1920 × 1080 VP9 video and Opus audio. No source media is bundled with this repository.

| Version | Import | Tracking | Usable samples | Render | Render fps | MP4 | Sample RGB PSNR | Audio offset |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Initial track | 18.30 s | 77.62 s | 182 / 301 | 274.65 s | 6.55 | 163.51 MB | 40.13–46.46 dB | -8.50 ms |
| With reacquisition | 8.26 s | 85.31 s | 289 / 301 | 402.31 s | 4.47 | 166.66 MB | 40.02–46.50 dB | -8.50 ms |

Both Blood compressed exports decoded fully. Each has **1,800 H.264 frames at 30 fps and 2,880,000 stereo sample frames at 48 kHz in ALAC**. The browser's sequential WebM decoder provided all 1,800 input frames. Render wall time includes the mix, drawing, frame capture for comparison, encoding and finalizing the local MP4. Import and tracking are separate. The checks exclude download time. The shared CPU was running other tests, so these single runs cannot isolate the cost of the change or predict performance on a Mac. No acceleration, transcription or extra audio tracks were included in this timing.

**Tracking** uses the [single-target Covryn port](tracking/). The seed covers the keypad. Its center is at 53.6% of the frame width and 25.3% of the frame height. Analysis uses 192 × 108 samples at six-frame intervals plus the last frame. At the preview threshold of 0.2, usable observations rose from 182 to 289 after adding a recovery search against the first patch. Twelve samples still lacked a confident match. The second run's median distance from the seed was 3.36 source pixels and its maximum was 79.53. This is coverage and displacement on a largely stationary keypad with hands moving over it. There is no labeled ground truth for accuracy or identity. No shot boundary was detected in this excerpt.

**Validation** uses a second decoder on the entire MP4. RGB PSNR compares decoded output with the local compositor before encoding. The first run sampled frames 0, 600, 900 and 1799. The second added frames 180 and 1440. Cross-correlation compares three 300 ms audio windows near the beginning, middle and end with the original decoded soundtrack. The measured offset stayed constant in each run. Negative values mean the exported audio led the reference. This check cannot establish the source camera's own lip sync.

To repeat the production test, save the [original WebM](https://upload.wikimedia.org/wikipedia/commons/b/bd/The_Barrett_Adding_Machine.webm) as `adding.webm`. Its SHA-256 digest is `05c03f2363b6dda393e264ac0fe1cb4910cf2f0b94d835f5cfabc2b81ed82a83`. Run from the repository root with the dependencies below.

```sh
CHROMIUM=/path/to/chromium OPENBLAS_NUM_THREADS=1 python3 web/tests/machine.py /tmp/take-one balanced 60 /path/to/adding.webm
```

**Editing checks** used [Make shorts](cuts/) to remove a reviewed filler and restore the previous edit, then combined two instances of a video fixture with a separate microphone WAV, an offset of +0.1 s for the camera and −0.1 s for the mic, B-roll, tracking, signature and title. The saved edit reloaded and rendered all 90 frames at 640 × 360. The English speech-to-short path produced the expected 22 reference words. See [speech fixtures](transcription/) for separate English and Tamil results. The long-source path skipped full audio decoding for a padded 538,788,872-byte fixture and read a 1.5-second, 72,000-frame WAV. This exercises the file-size threshold only. The two-hour synthetic interview check is documented above. Real interviews and independent webcam hardware remain field checks.

## A synthetic minute at 1080p

[Try this benchmark in your browser](https://abinavmoto.github.io/Take-one/docs/studio/?benchmark=1) or choose **File → Run 1080p benchmark**. Use the one-second check to verify the setup, then select 60 seconds. The benchmark keeps the current edit intact. It uses a separate audio source and produces a local MP4 and a downloadable JSON timing report. The browser reports timing, renderer, encoding mode and bytes. The Python harness performs the independent decode and sample checks below.

The [editable drive gear](design/README.md) has twelve five-second shots. It includes dimensional labels, highlighted captions, an assembly with arrays of fasteners, camera moves and an exploded view. A 4 ms timing pulse marks the first sample of each shot. This is a synthetic engineering animation benchmark. Camera decoding, narration, speech model loading and transcription are outside the measured interval.

| Encoder | First run | Batched writes | Batched frames/s | MP4 size | RGB PSNR on four frames |
| --- | ---: | ---: | ---: | ---: | ---: |
| Blood compressed H.264 | 714.43 s | 391.46 s | 4.60 | 94.50 MB | 39.12–44.10 dB |
| Compact browser H.264 | 533.50 s | 278.01 s | 6.47 | 55.77 MB | 40.20–42.70 dB |

Wall time starts before worker setup and includes mixing, drawing, four reference snapshots, encoding, MP4 assembly and closing the browser file. It excludes downloading and checking the result. Timing includes overlapping stages, so adding reported stage times double-counts some work. Initial runs competed for CPU. Host load fluctuated between and during repeats. These numbers do not establish a repeatable speed ratio or predict a Mac’s performance.

The updated worker collects small writes into a 2 MiB buffer. On Compact, the sink received 29 writes and spent 12.16 s writing, down from 261.01 s. Both encoders produced byte-identical files on repeat. See the [measured data and file checksums](benchmarks/drive-gear.json). Blood used 50 writes and spent 9.58 s in the file sink.

- Both movies passed independent full-stream decoding at 1920 × 1080, 30 fps, exactly 1,800 video frames and 60.000 seconds. Each ALAC stream contained 2,880,000 stereo sample frames at 48 kHz. All 12 pulses started at the intended sample, including the last at 55 s. This checks the timeline, mixer and export. Physical capture latency needs a separate test.
- Compare decoded frames 0, 600, 900 and 1,799 against their canvas RGB reference. Blood measured 44.104, 43.482, 40.902 and 39.120 dB. Compact measured 40.942, 42.696, 42.452 and 40.202 dB. Four samples cannot measure all motion artefacts. The compressed Blood file was larger than Compact here. In a [separate 12-frame test](codec/README.md) compressed Blood reduced the exact Blood stream by 69.9% with additional CPU cost.
- The screen, inset, captions and stereo composition test also passed on the updated worker. All 30 decoded frames showed the expected layers. The audio changed channels at sample 24,000. Separate one-second checks passed with both Exact YUV and compressed Blood.
- [Capture clock](audio/README.md) tests measured at most 1.92 ms displacement over a simulated minute at 500 ppm drift. Three stressed synthetic device runs kept endpoints aligned but reported 0.83–1.31 s of missing audio across takes lasting 2.23–2.64 s. Missing audio is flagged and padded with silence. Retake affected sections.
- [WebGPU](audio/GRAPHICS.md) passed offscreen shader and readback checks on a software adapter. There was no physical GPU available. These minute runs used the CPU renderer.
- [English transcription](transcription/README.md) recognized 22 words out of 22 in one 11-second reference recording. Local installation through review took 77.31 s on this loaded host, excluding file transfer. A cached offline retry completed without network requests and produced extra words at clipped boundaries.

## Earlier slider–crank baseline

The following measurements predate compressed Blood, timestamped capture and the batched file writer. Here “Blood” refers to the original Exact YUV mode.

### Two seconds from the same edit

First 60 frames of the supplied 12-second project, with 3D motion and a highlighted caption. Native delivery resolution, 30 fps, no sound. Times include worker setup, drawing, transfer, encoding and MP4 assembly up to the completed Blob. They exclude the subsequent browser download. The worker can encode one frame while the compositor draws another, so stage durations overlap.

| Format | Encoder | Run 1 | Repeat | File MB | RGB PSNR, first frame |
| --- | --- | ---: | ---: | ---: | ---: |
| 1920 × 1080 | Blood | 16.12 s | 10.24 s | 79.11 | 39.79 dB |
| 1920 × 1080 | Compact | 14.11 s | 19.67 s | 4.47 | 36.52 dB |
| 1080 × 1920 | Blood | 177.09 s | 60.14 s | 65.59 | 40.15 dB |
| 1080 × 1920 | Compact | 8.26 s | 10.26 s | 4.47 | 36.96 dB |

File size and PSNR use run 1. Each run exported the four cases sequentially. Shared CPU load changed throughout. The 177.09-second outlier spent 162.23 seconds on drawing and readback alone. The same portrait Blood test took 6.84 seconds in an earlier session and produced a byte-identical file. These runs show that output size differs substantially and that a single speed ratio would be misleading.

PSNR compares the first independently decoded RGB frame with its original canvas snapshot. It measures fidelity to the drawn frame. It says nothing about the physical accuracy of the mechanism or the artistic quality of the image. Each movie also passed a full decode and checks for frame count, codec, geometry, rate and duration. The Blood path retains the encoded 4:2:0 samples, with expected loss of chroma detail during RGB conversion.

### Longer samples and other tests

- A 90-frame Blood master took 14.23 seconds and produced 119.74 MB. A separate 30-frame animation with a test signal produced H.264 with 48 kHz ALAC in 6.21 seconds.

- Both **12-second Compact** examples contain all 360 frames. Wide was 26.88 MB and took 258.26 s. Vertical was 26.88 MB and took 68.59 s. The shared test host was also running other work. Load varied sharply between runs. The large difference cannot be attributed to aspect ratio. The software scene renderer consumed 248.56 s and 64.53 s respectively. These measurements preceded a pixel-equivalent optimization of the CPU copy step.
- **Screen + inset + caption + stereo**. A separate 30-frame 1920 × 1080 fixture took 10.39 s and wrote 2.07 MB directly to a browser file. Two generated canvas recordings supplied the screen and inset, with a mid-clip split. All decoded frames contained the expected layer colors and overlay. Two audio tracks switched channels exactly at sample 24,000 of 48,000. The decoded ALAC track matched the reference value on every sample. The fixture tests composition and synchronization of known sources. It does not measure physical device latency.
- **Capture**. Simulated display sharing produced 1920 × 1080 video. A separate controlled test captured four streams including shared audio, verified permission error handling and released devices. A combined run ended early under load. A 10 fps simulated-device retry recorded the display, camera and mic and restored all three after reload. Video wall time reached 9.6 s while the decoded mic was about 6.0 s. The UI warns about audio discrepancies over 350 ms. That warning cannot recover dropped samples. Sustained synchronized 1080p30 recording needs validation with real devices on macOS.
- **Speech assistance**. A 60 s stereo fixture took 159 ms to analyze after loading the model. The test repeated ten held-out spoken digits twice with controlled low-level noise. The model found all 20 separated speech intervals. In a separate app test, accepting five cuts reduced a 12 s example to 80 frames. Undo and redo restored the expected clip boundaries. Expect errors on machinery, music and quiet or overlapping speech. Audition each cut. See [method and licensing](audio/README.md).
- **Interfaces and geometry**. Tested desktop and narrow layouts, saved edits, split, undo/redo, title keys, imported SRT and OBJ, exporting and cancelling. Model tests exercised the CPU renderer and an emulated WebGL 2 context. The model uses actual 3D geometry. OBJ imports keep diffuse colors from a companion MTL. GLB and embedded glTF keep base colors and named parts. Rigs, skins and mapped textures are not imported.
- **Codec**. Independent decoding matched all expected YUV samples of 32 AVC test frames across four sizes. A synthetic 30-frame 1080p encode took 245 ms for a static image, 301 ms for a moving rectangle and 845 ms for full-field changes in Node. These numbers exclude rendering, packing and file I/O. The rapidly changing fixture generated 94.49 MB in a second. See [codec notes](codec/README.md).

## Operating limits

Use a Chromium desktop browser for testing. Oversized H.264 streams and ALAC in MP4 can exceed player capabilities. Try Compact for distribution. On this build the browser lacked AAC encoding, so Compact used ALAC for the sound test. AAC and hardware acceleration remain unverified. The file picker streams directly to the chosen destination. Without that API, output is capped at 512 MiB in memory. Video files over 512 MiB or 15 minutes use the [interview index](cuts/INTERVIEWS.md) or [range audio workflow](cuts/). Other source files are limited to 512 MiB, OBJ to 8 MB, GLB/glTF to 64 MB, and timelines to an hour. Decoded audio, the offline mix, artwork and video frames still consume memory. Use short takes. This is an alpha, with no measured performance on Apple Silicon.

## Reproduce from the repository root

Use Node 22.7 or newer and Python 3 with Playwright, Pillow and NumPy. Provide a Chromium executable and the independent command-line decoders. Use an empty temporary output directory. The tests host their own local servers.

```sh
node --test web/tests/edit.mjs web/tests/solid.mjs tests/web/capture_clock.mjs web/transcription/check.mjs
node web/codec/bench.mjs
DUMP=1 node web/codec/check.mjs
python3 web/codec/decode_check.py
export CHROMIUM=/path/to/chromium
out="$(mktemp -d)"
python3 web/tests/design.py "$out"
python3 web/tests/minute.py "$out" balanced
python3 web/tests/minute.py "$out" compact
python3 tests/web/sync_tracks.py
python3 tests/web/webgpu.py
python3 web/tests/workbench.py "$out"
python3 web/tests/composite.py "$out"
python3 web/tests/production.py "$out" wide/60/blood wide/60/compact vertical/60/blood vertical/60/compact
python3 web/tests/production.py "$out" wide/360/compact vertical/360/compact tone/30/compact
python3 tests/web/model_media.py
MODEL_GL_TEST=1 python3 tests/web/model_test.py
```

Rebuild the five Wasm modules with Blood 0.0.23 and a wasm32 toolchain using `web/codec/build.sh`, `web/mux/build.sh`, `web/audio/build.sh`, `web/design/build.sh` and `web/transcription/build.sh`. The [audio instructions](audio/README.md) cover separate model and device tests.
