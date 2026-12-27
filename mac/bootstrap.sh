#!/bin/bash
# Called only on the build Mac. Never bundled with the application.
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Use a native Apple Silicon Mac." >&2; exit 1; }
macos=$(sw_vers -productVersion)
[[ "${macos%%.*}" -ge 15 ]] || { echo 'Use macOS 15 or newer.' >&2; exit 1; }
xcode-select -p >/dev/null 2>&1 || { echo 'Install Xcode Command Line Tools 16.3 or newer first.' >&2; exit 1; }
printf 'int main(void) {return 0;}\n' | cc -x c -std=c23 -fsyntax-only -
cd -P "$(dirname "$0")/.."
out=${TAKE_ONE_TARGET:-"$PWD/studio/target"}
[[ "$out" == /* && ! -L "$out" ]] || exit 1
mkdir -p "$out"
stage=$(mktemp -d "$out/.tools.XXXXXX")
trap 'rm -rf "$stage"' EXIT
file=blood-0.0.23-macos-arm64.tar.gz
sha=f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355
if [[ -d "$PWD/mac/offline" ]]; then
    cp "$PWD/mac/offline/$file" "$stage/$file"
else
    curl -qfsSL --retry 3 --proto '=https' --proto-redir '=https' --tlsv1.2 "https://github.com/anomalyco/blood/releases/download/v0.0.23/$file" -o "$stage/$file"
fi
(cd "$stage"; printf '%s  %s\n' "$sha" "$file" | shasum -a 256 -c -)
mkdir "$stage/bin"
tar -xzf "$stage/$file" -C "$stage/bin"
chmod +x "$stage/bin/blood"
test -s "$stage/bin/std-store/sysroot.k2"
[[ ! -e "$out/mac-compiler" && ! -L "$out/mac-compiler" ]] || { echo "Choose an empty build directory." >&2; exit 1; }
mv "$stage/bin" "$out/mac-compiler"
