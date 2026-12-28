# Blood capture

`main.blood` owns the microphone and shared audio sample clock, PCM conversion,
meter, gap diagnostics, WAV writer and validation of replacement recordings.
The module has no imports. The browser supplies device permission prompts,
AudioData planes, local bytes and UI. The same clock runs in the local playback
reader when extracting a short range from a longer video.

## Record and recover

Select **Record** and choose a microphone. A microphone-only take avoids the
cost of camera or screen encoding. When recording video, **Reduce video load**
can help on a busy machine. On browsers with audio packet support the meter
reads the same PCM packets used by the recording. Browsers without an audio
track processor use their native recorder and display a notice that packet
timing is unavailable.

On a timing warning, stop and review the recording. Select the Voice clip in
Edit and check **Capture sync**. If a clean recording exists, choose
**Replace voice from WAV**. Use an integer PCM WAV at the same start time and
with the same channel count. Include the original full duration, even sections
already cut. The file may have a different sample rate. Blood checks the RIFF
header, sample format and sample count and checks the buffer after browser
decoding. Supported input is mono or stereo, 16/24/32-bit integer PCM,
8–192 kHz, at most one hour and 512 MiB, with the format and data headers
in the first 64 KiB.

One edit relinks every piece of the selected source, including duplicates.
Video, clip IDs, timeline positions, trims, gain and grouping stay in place.
Extra audio after the original endpoint stays unused. Undo restores the
previous source. The editor cannot infer the correct offset of an independently
started recording, detect different words or restore speech never received.
Listen for sync before export.

## Clock and memory

Each input owns an independent Wasm instance. A fixed 1,536,000-byte planar
transfer area handles up to 192,000 frames and two channels, with one 128 KiB
interleaved output block. Completed blocks become local browser Blobs. The
Wasm allocations do not grow with take duration. File storage and browser
decode memory still scale with duration. At 48 kHz stereo, PCM16 uses 11.52 MB
per minute before decoding.

Timestamps are placed by absolute sample position with 2 ms of tolerance.
Late callback arrival alone adds no silence. A forward jump inserts zeroes.
An overlapping packet contributes only its new suffix. The common stop cuts
the last packet or pads an early ending with silence. A 500 ms live stall is
provisional. Final diagnostics distinguish the leading delay, confirmed packet
gaps, overlap and signed tail. The 80 ms review threshold includes a positive
tail for missing audio. Physical devices, longer sessions and browser schedulers
can behave differently.

## Build and verify

From the repository root with Blood, Clang and wasm-ld available, run

```sh
(cd web/audio/capture && BLOOD_CALLS=off "${BLOOD:-blood}" build capture.begin \
  --target wasm32-unknown-unknown --emit cdylib --release \
  -o "$PWD/../../../docs/studio/blood-capture.wasm")
node --test tests/web/capture_clock.mjs
CHROMIUM=/path/to/chromium python3 tests/web/audio_packets.py
CHROMIUM=/path/to/chromium python3 tests/web/sync_tracks.py
CHROMIUM=/path/to/chromium python3 tests/web/audio_panels.py
CHROMIUM=/path/to/chromium python3 tests/web/audio_recovery.py
CHROMIUM=/path/to/chromium python3 tests/web/audio_studio.py
```

The browser tests need Python Playwright. The recovery check needs FFmpeg
with VP8. It creates a 300 ms gap, trims and splits the take, rejects invalid
files, replaces the recording, tests Undo, Redo and local reload, and checks
48,000 decoded samples on each channel of the exported movie. The 60-second
500 ppm clock test observed a maximum marker displacement of 92 samples
at 48 kHz, about 1.92 ms.

Chromium's real AudioData, MediaStreamTrackGenerator and MediaStreamTrackProcessor
delivered 3,000 timestamped packets in paced batches, with a deliberate
180 ms UI stall. The output matched all 1,440,000 signed marker samples at
48 kHz, including the last packet on immediate stop. Offset, overlap, missing
time and tail were all zero. This verifies 30 seconds of supplied timestamps.
The generated input runs independently of device or wall-clock speed.
Reloading with the capture module blocked left the editor usable and failed
microphone capture before a device request.

## Diagnostic measurements

A headless Chromium experiment used a deterministic, file-backed fake mic.
For simultaneous paths, an independent comparison searched the decoded audio
for 10 ms source signatures using normalized correlation above 0.60. Browser
processing varied with host load. These were individual runs on a shared
Linux host. Physical microphone performance remains unverified.

| Main thread | Wall time | Timestamp holes | Track processor signatures | AudioWorklet | MediaRecorder Opus |
| --- | ---: | ---: | ---: | ---: | ---: |
| No intentional stall | 3.006 s | 1.060 s | 198 | 145 | 191 |
| 350 ms stall | 3.025 s | 0.220 s | 277 | 238 | 275 |

Neither parallel path identified any source signature missing from the track
processor in these trials. A second cloned processor also found no additional
timestamps. Separate mic-only trials measured about 370 ms and 380 ms of
timestamp holes across roughly 2.5 seconds with browser voice processing
enabled and disabled, respectively. Disabling voice processing changed the
sample rate and channel count without resolving the holes. A phase marker
sometimes stayed continuous across fake-device timestamp jumps. A timestamp
hole measures missing time on the capture clock. Lost words cannot be counted
from timestamps alone. No parallel recorder or guessed speech fills these gaps.

The real Studio screen + camera + microphone test with fake devices on a
heavily contended host recorded a 16.2 s timeline with 9.63 s of absent
audio on the corrected clock. The live warning appeared, the persistent
review badge survived reload, and the replacement control remained available.
Treat that run as a warning and recovery test. It did not produce continuous
speech. A separate run with timestamped generated audio restored the saved
mix byte-for-byte with its endpoint within one sample of the camera track.
