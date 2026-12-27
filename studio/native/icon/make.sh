#!/bin/bash
# Build a complete multiresolution .icns using only macOS tools.
set -euo pipefail
cd -P "$(dirname "$0")"
to=$(mktemp -d)
trap 'rm -rf "$to"' EXIT
mkdir "$to/icon.iconset"
# Draw into a square backing buffer rather than taking a screenshot.
swift make.swift ../../../docs/assets/mark.svg "$to/base.png"
for n in 16 32 128 256 512; do
  sips -z "$n" "$n" "$to/base.png" --out "$to/icon.iconset/icon_${n}x${n}.png" >/dev/null
  sips -z "$((n*2))" "$((n*2))" "$to/base.png" --out "$to/icon.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$to/icon.iconset" -o "$to/icon.icns"
mv "$to/icon.icns" ../icon.icns
