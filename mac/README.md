# Take One Blood for Mac

**0.1.0 alpha 1 · Apple Silicon · macOS 15 or later**

Turn a machine photo or the slider-crank animation into a short narrated clip. The app uses the Blood software renderer, the Blood image package and a QuickTime file writer in Blood. Its interface is written with Blood UI. That package uses native macOS windowing and file dialogs. No Apple media codec, Cairo, FFmpeg, network service, project compiler or separate recorder is needed to render a movie.

### First movie

1. Open **Take One Blood** in Applications. Leave the visual empty for the crank demo, or choose a PNG or JPEG to zoom into.
2. Enter a title and a duration of 1–60 seconds. Select a 48 kHz 16-bit PCM WAV for optional narration. Mono is copied to both channels. Short takes are padded with silence and longer takes are rejected.
3. Use the demo captions, or choose a plain text file like [demo.txt](demo.txt). Each line starts with start and end times in milliseconds. Wrap one word or phrase in asterisks to highlight it.
4. Choose **Both** and export to a fresh name such as `Crank.mov`. The second movie appears beside it as `Crank-vertical.mov`. A completed first movie survives if you cancel the second.

```text
0 2000 Watch the *crank* rotate
2000 4000 The *rod* pushes and pulls
4000 6000 The slider moves *in a line*
```

Cues must stay within the movie and cannot overlap. Use up to 256 cues, 32 KiB of text and 30 printable ASCII characters per cue or title. Local inputs must be regular files up to 32 MiB each and photos up to 16 megapixels. Output is JPEG video in MOV at 24 fps, 640 × 360 or 360 × 640, with optional stereo PCM. Each movie is buffered separately up to 256 MiB. Detailed photos can hit the limit early.

### Build a package on your Mac

Download a source archive and extract it. The build Mac needs Xcode Command Line Tools 16.3 or newer with C23 support, Python 3 and either the two pinned Blood archives or network access to fetch them. The offline kit includes the archives inside `mac/offline/`. Both paths verify the same SHA-256 digests before extraction. Use **Build Mac Installer.command** at the repository root or run `bash mac/package.sh`. Standard macOS tools sign the app and assemble the installer. The compiler and test scripts stay on the build Mac.

The package and its SHA-256 checksum appear in `studio/target/`. The build checks the app before packaging and again after unpacking the installer. Open the package to install **Take One Blood.app** under Applications. A local preview package ends in `-unsigned.pkg`. The app has an ad hoc signature only. macOS may block a downloaded preview. Use a local source build or wait for a notarized package. Keep system protections enabled.

For signed distribution configure Developer ID Application and Installer identities in the build Mac's keychain. Set `TAKE_ONE_APP_ID`, `TAKE_ONE_INSTALLER_ID` and `TAKE_ONE_NOTARY_PROFILE` to the two identity names and the notarytool keychain profile name. Setting any one makes all three mandatory. The build then signs, notarizes, staples and verifies the installer. Never commit certificate files or credentials.

### Scope

This is the first Blood-only movie workflow. The older [source editor](../README.md#start-on-a-mac) uses a different native media path. It is excluded from the installer, as are live recording, video import, AI transcription, the editable multitrack timeline and H.264/MP4 output. The app does not upload media. To uninstall, remove Take One Blood from Applications. Saved movies and original inputs stay where you put them.
