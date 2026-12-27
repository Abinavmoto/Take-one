# Capture and speech detection

The studio uses the browser's MediaDevices API and MediaRecorder for local capture.
It creates individual display, camera, voice and optional shared-audio tracks.
Select the inputs before recording. Use HTTPS or localhost. Display sound depends
on the browser, operating system and surface selected. A browser may offer tab
sound only. Ending sharing stops the take. The app requests a finish after
512 MiB of received chunks across inputs, so the final chunk can exceed this size.
Input codecs depend on browser capabilities. With shared display video, the
camera requests an ideal 960 × 540 for an inset. The solo camera and display
request 1920 × 1080 at 30 fps. Hardware can negotiate another size or rate.
Track offsets and durations use the local clock when recorders start and stop.
Dropped frames and delayed audio input on a busy machine can affect sync.
The studio warns if the decoded audio length differs from the recording
clock by more than 350 ms. Check the take before editing. Browser or operating-system permission prompts
may require dismissal even after cancelling the operation.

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
