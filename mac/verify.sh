#!/bin/bash
# Verify a relocated app bundle with no repository or compiler on PATH.
set -euo pipefail
app=${1:?Expected absolute path to Take One Blood.app}
[[ "$app" == /* && -d "$app" ]] || exit 1
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
test -s "$res/demo.txt"
test -s "$res/TakeOne.icns"
test ! -e "$res/root"
plutil -lint "$app/Contents/Info.plist"
codesign --verify --deep --strict --verbose=2 "$app"
for exe in "$bin/TakeOne" "$bin/take-one-render"; do
    [[ "$(lipo -archs "$exe")" == arm64 ]] || { echo 'Expected arm64 only' >&2; exit 1; }
    linked=$(otool -L "$exe" | sed '1d')
    printf '%s\n' "$linked"
    if grep -Eiq 'cairo|ffmpeg|lib(avcodec|avformat|avfilter|avutil|swresample|swscale)|VideoToolbox|AVFoundation|AudioToolbox|CoreMedia[.]framework' <<< "$linked"; then
        echo 'Unexpected codec or media dependency' >&2; exit 1
    fi
    if grep -Ev '^[[:space:]]+(/usr/lib/|/System/Library/)' <<< "$linked"; then
        echo 'Dependency outside macOS' >&2; exit 1
    fi
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
env PATH=/nonexistent "$bin/TakeOne" --self-test
env PATH=/nonexistent "$bin/take-one-render" "$tmp/Test clip.mov" --seconds 6 --both --captions "$res/demo.txt"
test -s "$tmp/Test clip.mov" && test -s "$tmp/Test clip-vertical.mov" || exit 1
echo 'Relocated app and both render paths passed.'
