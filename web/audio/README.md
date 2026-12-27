# Capture and speech detection

The studio uses MediaDevices, MediaRecorder and timestamped audio packets for local capture.
It creates individual display, camera, voice and optional shared-audio tracks.
Select the inputs before recording. Use HTTPS or localhost. Display sound depends
on the browser, operating system and surface selected. A browser may offer tab
sound only. Ending sharing stops the take. The app requests a finish after
512 MiB of received chunks across inputs, so the final chunk can exceed this size.
Input codecs depend on browser capabilities. With shared display video, the
camera requests an ideal 960 × 540 for an inset. The solo camera and display
request 1920 × 1080 at 30 fps. Hardware can negotiate another size or rate.
Device prompts belong to the browser or operating system and may require dismissal after cancellation.

## Capture and playback sync

1. All tracks share one start and stop clock. If a preview frame includes a hardware capture timestamp and a media time on the expected clock, the editor corrects the initial video offset. Otherwise it uses the recorder start. Each clip rounds the common endpoint once to avoid a stray extra frame.
2. On compatible browsers, a [track processor](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrackProcessor) delivers microphone and system sound as individual AudioData packets. The editor places PCM16 samples by their absolute timestamps. Relative sources are normalized to the first packet. Delayed callbacks do not accumulate rounding error. A 2 ms tolerance absorbs minor clock jitter. A later packet that overlaps previous audio contributes only its new samples. A gap receives silence, with a notice for more than 80 ms of missing or overlapping sound. This preserves the position of later words and cannot reconstruct a lost word.
3. PCM WAV data is stored locally. One minute of stereo at 48 kHz takes about 11.52 MB. Local storage and the take limit apply. Device support varies. Browsers that lack main-thread audio packet processing use MediaRecorder. That path warns when the decoded duration differs by more than 350 ms. It cannot repair timestamps inside a recording.
4. When a project contains audible tracks the preview follows the audio device presentation position. Silent playback uses the monotonic clock. Export still schedules all tracks at 48 kHz with 1,600 samples per 30 fps frame.

### Measured limits

- Five deterministic sample tests cover late input, a 350 ms gap, duplicate stereo packets, relative timestamps, drift, and invalid input. In a synthetic 60-second run with 500 ppm source drift the largest sampled marker displacement was 92 samples, about 1.92 ms. This measures the timeline algorithm only.
- A headless Chromium test captured a moving 320 × 180 canvas and synthetic stereo sound, including a 140 ms main-thread stall. The 2.283 s run ended within one audio sample of the video wall clock. Mixed PCM matched exactly after browser storage and reload. Under strong CPU contention the test also reported 1.13 seconds of absent sound. Two repeats lasted 2.643 s and 2.231 s and reported 1.31 s and 0.83 s of missing audio respectively. The generated source delivered 167 and 166 packets. Both checks aligned the endpoint to within one sample and preserved the stored waveform. The warning counts timestamp gaps and trailing silence, so it describes gaps on the corrected clock rather than a count of words lost. Correct endpoints alone do not prove lip sync or intact speech. Monitor the warnings and review recordings before relying on them. Sustained hardware capture on a physical Mac has not been validated.

Run from the repository root.

```sh
node --test tests/web/capture_clock.mjs
CHROMIUM=/path/to/chromium python tests/web/sync_tracks.py
```

## What the automatic edit does

`docs/studio/autoedit.js` loads two same-origin static assets on first use,
`blood-speech.wasm` (4,975 bytes) and `speech.json` (6,788 bytes).
Audio stays on the machine. The Wasm module has zero imports.
The host takes the stronger of the first two channels in each window and
averages samples to 8 kHz. Blood computes 24 acoustic features on each
32 ms frame and runs a trained 20-unit ReLU network. The model has 521
parameters. It produces a speech score. The editor looks for agreement
between nearby frames and excludes very low-level signals. It pads speech
by 180 ms at each end and merges remaining gaps up to 350 ms.

The result is a list of suggested source ranges to retain. A result with
no ranges means **leave the take unchanged**. Check the suggested edits
before use, especially for quiet speech, overlapping sound, background music
or machinery. This model only classifies acoustic frames. It cannot transcribe,
judge semantic importance or pick a good take.

## Training and evaluation

We trained on 2,500 English spoken-digit recordings by five speakers from
the [Free Spoken Digit Dataset (FSDD) v1.0.10](https://github.com/Jakobovski/free-spoken-digit-dataset/tree/v1.0.10).
Four randomly sampled active windows per recording were mixed with generated
noise at 12 to 48 dB SNR. The negatives were synthetic noise, hum, tones and
transients. The split holds out the sixth speaker, `theo`, for evaluation.
It differs from the usual FSDD digit classification split. All six speakers
are male. This is a narrow development benchmark with synthetic negatives.

| Frame test | Result |
| --- | ---: |
| Training frames | 20,000 |
| Validation frames | 4,000 |
| True positives / false negatives | 1,961 / 39 |
| True negatives / false positives | 1,992 / 8 |
| Precision / recall | 99.59% / 98.05% |
| ROC AUC | 0.9990 |

On a Linux x86-64 host, all 400 sampled validation scores yielded the same
classification in Wasm and Python. The maximum absolute difference in predicted
probability was 0.0000021 or less. A headless Chromium test took 158.5 ms
for one analysis of 60 seconds of 48 kHz stereo audio with a warm model.
It detected 20 out of 20 separated utterances, retaining 13.344 seconds.
This fixture repeats ten held-out spoken digits twice in quiet generated
noise. The timing excludes initial asset loading and audio decoding.
Performance depends on the machine and workload. These measurements cannot
predict accuracy on unrestricted narration.

## Reproduce

The prebuilt assets are included. To rebuild the Wasm from repository root,
use Blood 0.0.23 with a wasm32 linker. Set `BLOOD` or `BLOOD_WASM_LD` if the
tools are outside the default search paths.

```sh
sh web/audio/build.sh
node tests/web/audio_model.mjs
CHROMIUM=/path/to/chromium python tests/web/audio_capture.py
CHROMIUM=/path/to/chromium python tests/web/audio_panels.py
CHROMIUM=/path/to/chromium python tests/web/audio_studio.py
```

The model tests use Node 22.7 or later. The capture test needs Playwright for
Python. It serves the local studio only on loopback and uses Chromium fake
devices. A display capture through `getDisplayMedia` produced a seekable
1920 × 1080 WebM recording on the test host. A separate four-track test uses
a live canvas and Web Audio tone as a shared display with sound alongside
Chromium's fake camera and mic. It checks decodable outputs, preview, device release,
permission denial, delayed permission, cancellation, missing display audio,
retries and the sharing-ended callback. The panel test checks camera overlay
order, pause audition, selection and ripple cuts in a sample project.
The full studio test exercises the live editor, import, speech edit, undo and
redo, screen and camera capture with a mic, local saving and reload. Set
`FSDD_DIR` for real spoken digits in place of the default procedural fixture.
The combined run used 10 fps simulated input devices to limit CPU load. A
default-rate attempt ended early on the busy test host. The rerun saved
three clips, but the decoded mic was shorter than the wall-clock estimate
for video. This verifies the capture and restore path only. Check sustained
frame rate and synchronization on the production machine.
Actual Mac hardware and OS permission dialogs require a separate manual check.

Optional model retraining overwrites `docs/studio/speech.json`. The reference
run used NumPy 2.3.5, SciPy 1.17.0 and scikit-learn 1.8.0. Extract the FSDD
v1.0.10 source archive outside the repository. Specify that path in `FSDD`.
The SHA-256 of the downloaded GitHub tarball used here was
`feb479fad3a37883c3d21ed7f982281c2dd1c18d5aefd7e8a5d50f58023392aa`.

```sh
export FSDD=/path/to/free-spoken-digit-dataset-1.0.10
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python web/audio/train.py "$FSDD/recordings" --test-output "$FSDD"
node tests/web/audio_model.mjs "$FSDD"
FSDD_DIR="$FSDD/recordings" CHROMIUM=/path/to/chromium python tests/web/audio_capture.py
```

The optional fixtures include sample audio. Leave them outside the repository.
The browser test with `FSDD_DIR` runs the 48 kHz fixture above and the Node
test with an input directory adds score parity checks and a separate 8 kHz
fixture containing 20 islands of sampled speech frames.

## Attribution

FSDD v1.0.10 by the Free Spoken Digit Dataset contributors is licensed
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
We extracted acoustic features and trained a new classifier using the
recordings plus generated noise. We distribute the learned weights in
`docs/studio/speech.json` under CC BY-SA 4.0 with attribution in that file.
The original recordings are excluded from the studio.
