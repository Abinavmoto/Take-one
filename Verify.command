#!/bin/bash
# Local native smoke test. Works only on copies of the bundled examples.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export BLOOD_CALLS=off
editor="$PWD/studio/target/bloodline"
if [[ "$(uname -sm)" != 'Darwin arm64' || ! -x "$editor" ]]; then
    echo "Build Take One with Setup.command on an Apple Silicon Mac first." >&2
    exit 1
fi
codesign --verify --strict studio/target/TakeOne.app
bash studio/verify-native.sh
[[ -x studio/target/take-one-mcp && -x studio/target/take-one-render ]] || { echo "Missing local tools. Run setup." >&2; exit 1; }
cast="$PWD/engines/Bloodcast.app"
if [[ ! -x "$cast/Contents/MacOS/Bloodcast" ]]; then cast=/Applications/Bloodcast.app; fi
[[ -x "$cast/Contents/MacOS/Bloodcast" ]] || { echo "Missing Bloodcast. Run Setup.command." >&2; exit 1; }
area=$(mktemp -d /tmp/takeone.XXXXXX)
trap 'rm -rf "$area"' EXIT
export BLOODLINE_CACHES="$area/cache"
mkdir "$area/cache"
studio/target/take-one-render "$area/test.mov" --seconds 1 --vertical
[[ -s "$area/test.mov" ]]
studio/target/take-one-mcp --project "$PWD/examples/Narrate" </dev/null >/dev/null
for kind in Wide Tall Narrate; do
    echo "Checking $kind…"
    cp -R "examples/$kind" "$area/$kind"
    (
        cd "$area/$kind"
        mkdir -p library films media
        "$editor" check
        "$editor" still opener.png --at 1
        "$editor" still recording.png --at 8
        [[ -s opener.png && -s recording.png ]]
        sips -g pixelWidth -g pixelHeight opener.png recording.png
        if [[ "$kind" == Wide ]]; then
            "$editor" export "$area/test.mp4"
            [[ -s "$area/test.mp4" ]]
        fi
    )
done
echo "All three projects rendered stills and the wide demo exported. No recording was started."
