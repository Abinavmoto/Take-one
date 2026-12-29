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
cp -R studio/bl portable/raster portable/movie portable/demo portable/studio-avc "$work/"
cp -R web/codec/src "$work/avc"
cp -R web/mux "$work/isom"
# Browser ABI annotations are not needed for ordinary native Blood-to-Blood
# calls. Keep every statement of the shared implementations unchanged.
for file in "$work/avc/avc.blood" "$work/isom/mp4.blood"; do
    sed '/^@export("/d' "$file" > "$file.native"
    mv "$file.native" "$file"
done
cache_id=$({ "$blood" --version; printf '%s\n' "$rev"; find studio/bl portable/raster portable/movie portable/demo web/codec/src web/mux -name '*.blood' -type f | LC_ALL=C sort | while IFS= read -r file; do shasum -a 256 "$file"; done; } | shasum -a 256 | cut -d ' ' -f 1)
printf 'namespace takefilm\npriv const CACHE_VERSION:str="%s"\n' "$cache_id" > "$work/demo/cache_version.blood"
cat > "$work/workspace.blood" <<'WORK'
Workspace {members:["bl","raster","movie","demo","avc","isom","studio-avc","pkg/image","pkg/verify"]}
WORK
cd "$work"
if [[ ${1:-} == --test ]]; then
    "$blood" test movie raster --engine native
fi
"$blood" build takefilm.main --release -o "$work/take-one-render"
mv "$work/take-one-render" "$out/take-one-render"
"$blood" build takeone_studio_avc.main --release -o "$work/take-one-studio-avc"
mv "$work/take-one-studio-avc" "$out/take-one-studio-avc"
