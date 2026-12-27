#!/bin/bash
# Build a clean Apple Silicon product without the native studio / recorder.
set -euo pipefail
unset CDPATH
export PATH=/usr/bin:/bin:/usr/sbin:/sbin BLOOD_CALLS=off MACOSX_DEPLOYMENT_TARGET=15.0
cd -P "$(dirname "$0")/.."
repo=$PWD
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Use an Apple Silicon Mac with macOS 15 or later." >&2; exit 1; }
dest=${TAKE_ONE_OUTPUT:-"$repo/studio/target"}
[[ "$dest" == /* && ! -L "$dest" ]] || exit 1
mkdir -p "$dest"
work=$(mktemp -d "$dest/.take-one.XXXXXX")
trap 'rm -rf "$work"' EXIT
export TAKE_ONE_TARGET="$work/build"
export BLOOD="$TAKE_ONE_TARGET/mac-compiler/blood"
export BLOOD_SOURCE_ARCHIVE="$work/blood.tar.gz"
version=0.1.0-alpha.1
name="Take-One-$version-macOS-arm64"
app="$work/Take One Blood.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
mkdir -p "$bin" "$res" "$work/ui"
if [[ -n "${TAKE_ONE_APP_ID:-}${TAKE_ONE_INSTALLER_ID:-}${TAKE_ONE_NOTARY_PROFILE:-}" ]]; then
    : "${TAKE_ONE_APP_ID:?Developer ID Application identity required}"
    : "${TAKE_ONE_INSTALLER_ID:?Developer ID Installer identity required}"
    : "${TAKE_ONE_NOTARY_PROFILE:?Notary keychain profile required}"
    signing=(--sign "$TAKE_ONE_APP_ID" --timestamp --options runtime)
    package_signing=(--sign "$TAKE_ONE_INSTALLER_ID" --timestamp)
else
    name="$name-unsigned"
    signing=(--sign -)
fi
[[ ! -e "$dest/$name.pkg" && ! -e "$dest/$name.pkg.sha256" ]] || { echo "Move the previous build out of $dest before rebuilding." >&2; exit 1; }
echo '1/5   Fetching the pinned Blood compiler and sources'
bash mac/bootstrap.sh
rev=f3fc22cb0beab5bef698feaf274a7d472deb61af
if [[ -d "$repo/mac/offline" ]]; then
    export BLOOD_SOURCE_ARCHIVE="$repo/mac/offline/blood-$rev.tar.gz"
    [[ -s "$BLOOD_SOURCE_ARCHIVE" ]] || { echo "Missing offline Blood sources." >&2; exit 1; }
else
    curl -qfsSL --retry 3 --proto '=https' --proto-redir '=https' --tlsv1.2 -o "$BLOOD_SOURCE_ARCHIVE" "https://github.com/anomalyco/blood/archive/$rev.tar.gz"
fi
echo '2/5   Building and testing the Blood movie renderer'
# In a fresh target portable/build.sh verifies the archive's SHA-256 before extraction.
bash portable/build.sh --test
python3 portable/test_export.py
cp "$TAKE_ONE_TARGET/take-one-render" "$bin/"
echo '3/5   Building the Blood desktop interface and icon'
tar -xzf "$BLOOD_SOURCE_ARCHIVE" -C "$work/ui" --strip-components 1 "blood-$rev/pkg/abi" "blood-$rev/pkg/ui" "blood-$rev/LICENSE"
cp -R "$TAKE_ONE_TARGET/blood-packages-$rev/image" "$TAKE_ONE_TARGET/blood-packages-$rev/verify" "$work/ui/pkg/"
cp -R portable/macui mac/icon "$work/ui/"
cat > "$work/ui/workspace.blood" <<'BLOOD'
Workspace {members:["pkg/verify","pkg/image","pkg/abi","pkg/ui","pkg/ui/authority","pkg/ui/doc","pkg/ui/handoff","pkg/ui/render_plan","pkg/ui/tokens","pkg/ui/desktop","pkg/ui/app","macui","icon"]}
BLOOD
(
    cd "$work/ui"
    "$BLOOD" build takemac.main --release -o "$bin/TakeOne"
    "$BLOOD" build makeicon.main --release -o "$work/makeicon"
    "$work/makeicon" "$res/TakeOne.icns"
)
cp mac/Info.plist "$app/Contents/"
cp mac/demo.txt "$res/"
cp "$work/ui/LICENSE" "$res/Blood-LICENSE.txt"
cp "$TAKE_ONE_TARGET/mac-compiler/THIRD-PARTY-NOTICES.md" "$TAKE_ONE_TARGET/mac-compiler/UNICODE-LICENSE.txt" "$res/"
cp studio/LICENSE "$res/Bloodline-LICENSE.txt"
cp studio/licenses/bloodshot.txt "$res/Bloodshot-LICENSE.txt"
echo '4/5   Signing the app and verifying both movie formats'
codesign --force "${signing[@]}" --identifier io.github.abinavmoto.takeone.render "$bin/take-one-render"
codesign --force "${signing[@]}" "$app"
bash mac/verify.sh "$app"
echo '5/5   Creating the installer'
if [[ -n "${TAKE_ONE_APP_ID:-}" ]]; then
    productbuild --product mac/requirements.plist --component "$app" /Applications "${package_signing[@]}" "$work/$name.pkg"
    xcrun notarytool submit "$work/$name.pkg" --keychain-profile "$TAKE_ONE_NOTARY_PROFILE" --wait
    xcrun stapler staple "$work/$name.pkg"
    xcrun stapler validate "$work/$name.pkg"
    pkgutil --check-signature "$work/$name.pkg"
    spctl --assess --type install --verbose=4 "$work/$name.pkg"
else
    productbuild --product mac/requirements.plist --component "$app" /Applications "$work/$name.pkg"
    echo 'Local preview. Installer unsigned, app signed ad hoc. No Apple notarization.'
fi
pkgutil --expand-full "$work/$name.pkg" "$work/unpacked"
payload=$(find "$work/unpacked" -type d -name 'Take One Blood.app' -print -quit)
[[ -n "$payload" ]] || { echo "No app in installer payload" >&2; exit 1; }
bash mac/verify.sh "$payload"
(cd "$work"; shasum -a 256 "$name.pkg" > "$name.pkg.sha256")
mv "$work/$name.pkg" "$work/$name.pkg.sha256" "$dest/"
printf 'Ready  %s/%s.pkg\n' "$dest" "$name"
