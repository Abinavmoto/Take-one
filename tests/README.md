# Reproduce the headless checks

Use the Blood 0.0.23 compiler and the matching Bloodshot audio package. The commands below run from the package root in Bash. The Mac setup puts the compiler under `studio/vendor/bloodshot/.toolchain`. For development on Linux, supply your Blood executable on PATH and set BLOODSHOT_SOURCE to the pinned checkout with its matching packages.

```bash
set -e
if ! command -v blood >/dev/null; then
    compiler=$(ls -d "$PWD"/studio/vendor/bloodshot/.toolchain/*/bin/blood | head -1)
    export PATH="$(dirname "$compiler"):$PATH"
fi
work=$(mktemp -d)
mkdir -p "$work"/{line,caption,field,pkg}
cp -R "${BLOODSHOT_SOURCE:-studio/vendor/bloodshot}/pkg/audio" "$work/pkg/"
cp -R studio/bl "$work/"
cp studio/app/{project,effects,narration,subtitles,sound}.blood tests/{narration,subtitles}_tests.blood tests/audio/{fixture,mixer_tests}.blood "$work/line/"
cp studio/templates/caption.blood tests/caption_tests.blood "$work/caption/"
cp examples/Narrate/clips/field.blood tests/field_tests.blood "$work/field/"
echo 'Workspace { members: ["line", "bl", "caption", "field", "pkg/audio"] }' >"$work/workspace.blood"
echo 'Package { name: "bloodline", deps: [Dep { name: "audio", caps: [.Fs] }], caps: [.Fs] }' >"$work/line/package.blood"
for pkg in caption field; do
    echo "Package { name: \"$pkg\", deps: [Dep { name: \"bl\", caps: [] }], caps: [] }" >"$work/$pkg/package.blood"
done
(cd "$work" && blood check bloodline caption field bl && blood test bloodline caption field --engine native)
```

The in-memory stereo fixture substitutes for the Mac media decoder. The real mixer operates on stereo PCM. Scene tests check geometry and highlight changes. A native macOS test of capture, export, audio sync and actual Tamil font shaping is still required. Run Verify.command after the Mac build for project rendering checks.
