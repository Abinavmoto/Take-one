#!/bin/bash
set -euo pipefail
cd -P "$(dirname "$0")/.."
export BLOOD_CALLS=off
blood=${BLOOD:-"$PWD/studio/vendor/bloodshot/.toolchain/blood-0.0.23-f3fc22cb0/bin/blood"}
out=${TAKE_ONE_TARGET:-"$PWD/studio/target"}
[[ "$out" == /* && "$blood" == /* && -x "$blood" ]] || { echo "Use Setup.command or set BLOOD to an absolute Blood 0.0.23 path." >&2; exit 1; }
mkdir -p "$out"
work=$(mktemp -d "$out/.portable.XXXXXX")
trap 'rm -rf "$work"' EXIT
source scripts/packages.sh
mkdir "$work/pkg"
cp -R "$pkg/image" "$pkg/verify" "$work/pkg/"
cp -R studio/bl portable/raster portable/movie portable/demo "$work/"
cat > "$work/workspace.blood" <<'WORK'
Workspace {members:["bl","raster","movie","demo","pkg/image","pkg/verify"]}
WORK
cd "$work"
if [[ ${1:-} == --test ]]; then
    "$blood" test movie raster --engine native
fi
"$blood" build takefilm.main --release -o "$work/take-one-render"
mv "$work/take-one-render" "$out/take-one-render"
