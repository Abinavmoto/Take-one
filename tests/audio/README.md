# Headless narration mixer tests

The actual Bloodline mixer runs on in-memory stereo PCM at 48 kHz. The fixture replaces the Mac file reader only. These tests cover positive and negative mic offsets, limiter latency compensation, peak ceiling, muting and an ambient track with ducking enabled. The generated pulses are test signals. The tests do not exercise microphone permissions, audio decoding, speaker output or video export.

Run from the package root in Bash with Blood 0.0.23 on PATH. After setup, the Bloodshot snapshot lives in `studio/vendor/bloodshot`. Set `BLOODSHOT_SOURCE` to its path if testing with a separate source checkout.

```bash
set -e
audio_root="${BLOODSHOT_SOURCE:-studio/vendor/bloodshot}/pkg/audio"
scratch="$(mktemp -d)"
mkdir "$scratch/line" "$scratch/pkg"
cp -R "$audio_root" "$scratch/pkg/"
cp studio/app/{project,effects,subtitles,narration,sound}.blood tests/audio/{fixture,mixer_tests}.blood "$scratch/line/"
echo 'Workspace { members: ["pkg/audio", "line"] }' > "$scratch/workspace.blood"
echo 'Package { name: "bloodline", deps: [Dep { name: "audio", caps: [.Fs] }], caps: [.Fs] }' > "$scratch/line/package.blood"
(cd "$scratch" && blood test bloodline --engine native)
```

The temporary workspace is independent of the Mac app. Keep the fixture out of the real editor package because the app already defines File and Library.
