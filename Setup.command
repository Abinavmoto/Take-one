#!/bin/bash
# Take One. Build locally from the pinned sources, without installing system-wide commands.
set -euo pipefail
unset CDPATH
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd -P "$(dirname "$0")"
export BLOOD_CALLS=off GIT_TERMINAL_PROMPT=0
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ "$#" == 0 ]] || fail "Run Setup.command without options. This version omits automatic transcription."
[[ ! -L studio && ! -L studio/target && ! -L studio/vendor ]] || fail "Use a fresh copy without linked build folders."
[[ ! -e studio/target/TakeOne.app && ! -L studio/target/TakeOne.app ]] || fail "TakeOne.app already exists. Open studio/target/TakeOne.app or build in a fresh copy."
[[ "$(uname -sm)" == "Darwin arm64" ]] || fail "Use an Apple Silicon Mac. Run Terminal natively, with Rosetta switched off."
os=$(sw_vers -productVersion)
[[ "${os%%.*}" -ge 15 ]] || fail "Take One requires macOS 15 or later."
xcode-select -p >/dev/null 2>&1 || fail "Install Xcode Command Line Tools 16.3+ first using xcode-select --install."
for t in git rsync perl cc curl codesign shasum tar mktemp swift sips iconutil; do
    command -v "$t" >/dev/null || fail "Missing $t. See README.md for build requirements."
done
echo 'int main(void){return 0;}' | cc -x c -std=c23 -fsyntax-only - || fail "Use current Xcode Command Line Tools with C23 support."
echo "1/5   Checking the Bloodcast recorder…"
sh ./setup-cast.sh
cd studio
pin=a365c3b051841d321032bde2e30b309873d7eafa
shot="$PWD/vendor/bloodshot"
echo "2/5   Preparing pinned Bloodshot and Blood 0.0.23…"
[[ ! -L vendor && ! -L "$shot" && ! -L target ]] || fail "Use a fresh copy of the studio folder without symlinks."
mkdir -p vendor
if [[ ! -e "$shot" ]]; then
    tmp=$(mktemp -d "$PWD/vendor/.setup.XXXXXX")
    trap 'rm -rf "$tmp"' EXIT
    git -C "$tmp" init -q
    git -C "$tmp" fetch -q --depth 1 https://github.com/anomalyco/bloodshot.git "$pin"
    git -C "$tmp" checkout -q --detach FETCH_HEAD
    [[ "$(git -C "$tmp" rev-parse HEAD)" == "$pin" ]] || fail "Unexpected checkout."
    mv "$tmp" "$shot"
    trap - EXIT
fi
[[ -d "$shot/.git" && "$(git -C "$shot" rev-parse HEAD)" == "$pin" ]] || fail "Different Bloodshot checkout. Use a fresh copy of Take One."
[[ ! -L "$shot/.toolchain" && ! -L "$shot/pkg" ]] || fail "Use an unlinked Bloodshot checkout."
bash "$shot/scripts/install-toolchain.sh"
echo "3/5   Building Take One tools…"
bash ../mcp/build.sh
bash ../portable/build.sh
echo "4/5   Preparing the app icon…"
bash native/icon/make.sh
echo "5/5   Building the Take One editor…"
bash ./build
printf '\nReady. Open studio/target/TakeOne.app\n'
