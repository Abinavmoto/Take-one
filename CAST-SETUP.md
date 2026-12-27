# Bloodcast on Apple Silicon

Open **Setup.command** once from the extracted folder to build both the editor and the recorder. When it finishes, open **studio/target/TakeOne.app**. Keep the whole folder in place. To build the recorder alone, run `sh setup-cast.sh` from this directory.

## Requirements

Use macOS 15 or newer, a native Apple Silicon terminal and Xcode Command Line Tools 16.3 or newer with C23 support. The build needs internet access to GitHub. It uses the Mac's supplied shells, Git, Perl, rsync, curl, tar, shasum, code signing tools and icon utilities. The scripts fetch the Blood compiler for you. Neither Python nor CMake is required.

The recorder builder checks `engines/Bloodcast.app` and then `/Applications/Bloodcast.app`. It reuses an executable already there and leaves it untouched. An existing recorder may have a different command interface. Setup stops if a local recorder is incomplete or the editor app already exists. Use a fresh extraction to rebuild.

## Voice and captions

Enable the microphone in Bloodcast before recording. Keep the original recording folder, including `mic.m4a` and `cast.json`. **Add take** mixes the enabled audio into the video. Mute the microphone in Bloodcast before importing if you also plan to add the same narration as a separate track.

The bundled build skips Bloodcast’s optional speech-recognition helper. Voice recording and manually timed captions work independently of downloaded speech models. The upstream recorder may still display transcription controls. An existing installation retains its own features.

## Build checks

Before extraction, the shell verifies SHA-256 checksums for the [Bloodcast 0.6.0-alpha source](https://github.com/alexeira/bloodcast/tree/477b2244fbf458d2e4d039312b9c8f5deb88589a) and the [Blood 0.0.23 compiler](https://github.com/anomalyco/blood/releases/tag/v0.0.23). It checks the package lock before and after running the [bundle script](https://github.com/alexeira/bloodcast/blob/477b2244fbf458d2e4d039312b9c8f5deb88589a/scripts/bundle.sh) in a private staging folder. The verified, ad-hoc signed app stays in `engines/Bloodcast.app`. The script installs no global tools.

These local builds are unsigned by a developer identity and have no Apple notarization. macOS will ask for recording permissions. Try a short recording with non-sensitive material and check audio sync before a full session. The shell syntax was checked on Linux. Compilation, signing, permissions and live capture still need testing on a Mac.
