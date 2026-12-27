#!/bin/sh
# Build the pinned recorder locally. The transcription helper is excluded.
set -eu
umask 077
unset CDPATH
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd -P "$(dirname "$0")"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[ "$#" -eq 0 ] || fail "Run sh setup-cast.sh without options. This build excludes the speech helper."
case "$PWD" in *:*|*'
'*) fail "Use a folder path without colons or line breaks." ;; esac
[ "$(uname -sm)" = 'Darwin arm64' ] || fail "Run natively on an Apple Silicon Mac."
os=$(sw_vers -productVersion)
[ "${os%%.*}" -ge 15 ] || fail "Requires macOS 15 or later."
engines="$PWD/engines"
target="$engines/Bloodcast.app"
[ ! -L "$engines" ] && [ ! -L "$target" ] || fail "The local recorder folder or app is a symlink. Use a fresh copy."
for app in "$target" /Applications/Bloodcast.app; do
    if [ -f "$app/Contents/MacOS/Bloodcast" ] && [ -x "$app/Contents/MacOS/Bloodcast" ]; then
        printf 'Using existing %s unchanged.\n' "$app"
        exit 0
    fi
    [ "$app" != "$target" ] || [ ! -e "$target" ] || fail "Incomplete local recorder. Use a fresh copy. No files were replaced."
done
xcode-select -p >/dev/null 2>&1 || fail "Install Xcode Command Line Tools 16.3+ first."
for cmd in curl shasum tar mktemp codesign sips iconutil git cc; do
    command -v "$cmd" >/dev/null || fail "Missing $cmd. See CAST-SETUP.md."
done
[ -x /usr/libexec/PlistBuddy ] || fail "Missing PlistBuddy."

commit=477b2244fbf458d2e4d039312b9c8f5deb88589a
cast_sha=b6319ee40f4b44b15d9df9d8f69df2d556f248b9a3b2203cf468514c69f3bf4e
tool_sha=f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355
lock_sha=d7cf8144a357598bc23eacef3986f7e295f7fc654c01665f515052d37de5a4cd
verify() {
    digest=$(shasum -a 256 < "$1")
    [ "${digest%% *}" = "$2" ] || fail "Checksum mismatch for ${1##*/}. Stopped without installing."
}
fetch() {
    curl -q --proto '=https' --proto-redir '=https' --fail --location --retry 2 --connect-timeout 30 --output "$2" "$1"
    verify "$2" "$3"
    tar -xzf "$2" -C "$4"
}

mkdir -p "$engines"
tmp=$(mktemp -d "$engines/.cast-build.XXXXXX")
trap 'rm -rf "$tmp"' 0
trap 'exit 1' HUP INT TERM
tools="$tmp/compiler"
src="$tmp/bloodcast-$commit"
mkdir "$tools" "$tmp/home" "$tmp/temp" "$tmp/cache"
fetch "https://codeload.github.com/alexeira/bloodcast/tar.gz/$commit" "$tmp/source.tar.gz" "$cast_sha" "$tmp"
verify "$src/package.lock" "$lock_sha"
fetch "https://github.com/anomalyco/blood/releases/download/v0.0.23/blood-0.0.23-macos-arm64.tar.gz" "$tmp/tools.tar.gz" "$tool_sha" "$tools"
[ -s "$tools/std-store/sysroot.k2" ] && [ -s "$tools/blood" ] || fail "Unexpected Blood 0.0.23 compiler archive."
chmod 700 "$tools/blood"
printf 'Building Bloodcast 0.6.0-alpha with Blood 0.0.23.\n'
(
    cd "$src"
    env -i HOME="$tmp/home" TMPDIR="$tmp/temp/" PATH="$tools:$PATH" LANG=en_US.UTF-8 \
        BLOOD_TOOLCHAIN=local BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CALLS=off GIT_TERMINAL_PROMPT=0 \
        BLOODCAST_CACHE="$tmp/cache" XDG_CACHE_HOME="$tmp/cache" BLOODCAST_WITHOUT_EARS=1 \
        /bin/sh scripts/bundle.sh
)
verify "$src/package.lock" "$lock_sha"
bundle="$src/Bloodcast.app"
codesign --verify --strict "$bundle"
[ -x "$bundle/Contents/MacOS/Bloodcast" ] || fail "Recorder build failed. Missing executable."
[ ! -e "$bundle/Contents/MacOS/bloodcast-ears" ] || fail "Unexpected speech helper."
# Reserve a new bundle before moving its signed contents on the same filesystem.
mkdir "$target" || fail "A recorder already exists. No files were replaced."
if ! mv "$bundle/Contents" "$target/Contents"; then
    rmdir "$target" || true
    fail "Could not place the recorder in engines."
fi
printf 'Ready. Recorder saved in %s\n' "$target"
