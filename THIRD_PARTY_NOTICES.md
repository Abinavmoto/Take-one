# Third-party notices

Take One itself is licensed under the GNU Affero General Public License, version 3 only (`AGPL-3.0-only`). See [LICENSE](LICENSE).

This file lists third-party software, models, fonts, media and other material that Take One bundles in this repository or loads at runtime. Licenses below were checked against the named source (upstream LICENSE or COPYING file, package metadata, model card, or the license notice already stored in this repository). Take One's own Blood sources, compiled `docs/studio/*.wasm` modules, relay Worker code, screenshots and generated example media are first-party work under `AGPL-3.0-only` and are omitted from the table.

"Bundled" means the files are in this git repository. "Fetched at runtime" means the studio downloads them in the browser when a feature is used. "Fetched at build" means a Mac or Linux setup script downloads them while building; they are not checked in.

## Bundled in this repository

| Name | Version | Source | License | How it is used |
| --- | --- | --- | --- | --- |
| Bloodline (adapted editor sources) | commit `2d64b81ef3962d3575af74569ba1892541be1d3b` | https://github.com/iway1/bloodline | MIT. Copyright Isaac Way 2026. Full text in [studio/LICENSE](studio/LICENSE). | Bundled under `studio/` |
| Bloodshot license notice | commit `a365c3b051841d321032bde2e30b309873d7eafa` | https://github.com/anomalyco/bloodshot | MIT. Copyright Anomaly 2026. Full text in [studio/licenses/bloodshot.txt](studio/licenses/bloodshot.txt). | Bundled notice; editor sources adapted from this tree |
| Covryn tracker port | commit `ce747db498fa3a0000bd3a4bc25974b6de87527c` of https://github.com/Abinavmoto/Covryn, derived from FilterPy | https://github.com/Abinavmoto/Covryn | MIT. Copyright (c) 2015 Roger R. Labbe Jr and Copyright (c) 2026 FilterPy Rust contributors. Full text in [web/tracking/COVRYN-LICENSE.txt](web/tracking/COVRYN-LICENSE.txt). | Bundled under `web/tracking/` |
| OpenMono subsets | website fonts `openmono-brand-700.woff2`, `openmono-cond-500.woff2`, `openmono-kinky-400.woff2` | https://github.com/anomalyco/blood/tree/72509333f43cbdfae3cb6d24b300289b18a35462/site/vendor/landing-base/public/fonts | SIL Open Font License 1.1. Full text in [docs/fonts/OpenMono-OFL.txt](docs/fonts/OpenMono-OFL.txt). | Bundled; loaded by the website |
| Anton lettering | wordmark outlines in [docs/assets/wordmark.svg](docs/assets/wordmark.svg) | Same Blood site fonts tree; OFL text from https://github.com/googlefonts/AntonFont | SIL Open Font License 1.1. Full text in [docs/fonts/anton-OFL.txt](docs/fonts/anton-OFL.txt). The Anton `.woff2` file is not in this repository. | Bundled as outlined SVG paths |
| Speech detector weights | `docs/studio/speech.json` version 1 | Trained on Free Spoken Digit Dataset v1.0.10: https://github.com/Jakobovski/free-spoken-digit-dataset/tree/v1.0.10 | CC BY-SA 4.0, as recorded in the JSON `license` and `attribution` fields. FSDD's README states CC BY-SA 4.0. The FSDD repository has no separate LICENSE file. | Bundled |
| Tracking test clip | `tests/web/fixtures/3d-printing-fims.webm` | "3D Printing at FIMS Library" by Gogerr, Wikimedia Commons | CC BY 4.0. Notice in [tests/web/fixtures/README.md](tests/web/fixtures/README.md). | Bundled test fixture |

## Fetched at build time

These tools are downloaded by `Setup.command`, `setup-cast.sh`, `scripts/packages.sh` or `mac/bootstrap.sh`. They are not vendored in this repository (`.gitignore` ignores `vendor/` and `engines/`).

| Name | Version | Source | License | How it is used |
| --- | --- | --- | --- | --- |
| Blood compiler, standard library and packages | commit `f3fc22cb0beab5bef698feaf274a7d472deb61af` | https://github.com/anomalyco/blood | MIT. Copyright Anomaly 2026. Confirmed from that commit's `LICENSE`. | Fetched at build |
| Bloodshot | commit `a365c3b051841d321032bde2e30b309873d7eafa` | https://github.com/anomalyco/bloodshot | MIT. Copyright Anomaly 2026. Confirmed from that commit's `LICENSE`. | Fetched at build |
| Bloodline | commit `2d64b81ef3962d3575af74569ba1892541be1d3b` | https://github.com/iway1/bloodline | MIT. Copyright Isaac Way 2026. Confirmed from that commit's `LICENSE`. | Fetched at build; adapted sources also bundled |
| Bloodcast | commit `477b2244fbf458d2e4d039312b9c8f5deb88589a` | https://github.com/alexeira/bloodcast | MIT. Copyright alexeira 2026. Confirmed from that commit's `LICENSE`. | Fetched at build |

## Fetched at runtime by the studio

The studio verifies pinned byte sizes and SHA-256 hashes before running these files. They are not checked in.

| Name | Version | Source | License | How it is used |
| --- | --- | --- | --- | --- |
| occt-import-js | 0.0.23 | https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/ (`occt-import-js.js`, `occt-import-js.wasm`); upstream https://github.com/kovacsv/occt-import-js | LGPL-2.1. npm `license` field and `LICENSE.md` at tag `0.0.23` are the GNU Lesser General Public License version 2.1. | Fetched at runtime from jsDelivr for STEP import |
| Open CASCADE Technology (OCCT) | 7.6.1, submodule commit `d2abb6d844231cb8f29be6894440874a4700e4a5` of occt-import-js 0.0.23 | https://git.dev.opencascade.org/repos/occt.git ; version from `src/Standard/Standard_Version.hxx` at that commit | LGPL-2.1 with the Open CASCADE exception (`OCCT_LGPL_EXCEPTION.txt` on the OCCT site and in the OCCT tree). | Compiled into the occt-import-js WebAssembly module; fetched at runtime |
| kokoro-js | 1.2.1 | https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js ; upstream https://github.com/hexgrad/kokoro | Apache-2.0. npm metadata and the hexgrad/kokoro LICENSE file. | Fetched at runtime from jsDelivr |
| Transformers.js | 3.5.1 | https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ (`ort-wasm-simd-threaded.jsep.mjs`, `ort-wasm-simd-threaded.jsep.wasm`); package https://github.com/huggingface/transformers.js | Apache-2.0. Confirmed from the 3.5.1 `package.json` `license` field. | Fetched at runtime from jsDelivr. The `kokoro.web.js` bundle also contains Transformers.js code. |
| ONNX Runtime Web (inside Transformers.js 3.5.1) | `onnxruntime-web` 1.22.0-dev.20250409-89f8206ba4, as declared by Transformers.js 3.5.1 | Bundled in the Transformers.js 3.5.1 dist files above; upstream https://github.com/microsoft/onnxruntime | MIT. Confirmed from the onnxruntime LICENSE at v1.22.0. | Fetched at runtime as part of the TTS pack |
| phonemizer | 1.2.1 | npm dependency of kokoro-js 1.2.1 (`phonemizer` `^1.2.1`); https://www.npmjs.com/package/phonemizer | Apache-2.0 for the phonemizer package itself (npm metadata and `LICENSE` in the 1.2.1 tarball). The package README says it uses eSpeak NG. | Fetched at runtime inside `kokoro.web.js` |
| eSpeak NG | bundled inside `kokoro.web.js` 1.2.1 (the file contains eSpeak NG WebAssembly bindings) | https://github.com/espeak-ng/espeak-ng | GPL-3.0 for the eSpeak NG program (`COPYING`). The same tree also ships `COPYING.APACHE`, `COPYING.BSD2` and `COPYING.UCD` for some components. | Fetched at runtime inside `kokoro.web.js` |
| Kokoro-82M ONNX | revision `1939ad2a` of `onnx-community/Kokoro-82M-v1.0-ONNX` | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX ; original model https://huggingface.co/hexgrad/Kokoro-82M | Apache-2.0. Hugging Face model cards for both `hexgrad/Kokoro-82M` and the ONNX conversion report `apache-2.0`. | Fetched at runtime from Hugging Face |
| vosk-browser | 0.0.8 | https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js ; upstream https://github.com/ccoreilly/vosk-browser | Apache-2.0 (`COPYING` in the vosk-browser repository; npm metadata). The project NOTICE also lists Kaldi (Apache-2.0), CLAPACK (BSD-like), zlib, libarchive (BSD), and Emscripten/musl (MIT). npm dependency `uuid` 9.0.0 is MIT. | Fetched at runtime from jsDelivr |
| Vosk small US English model | `vosk-model-small-en-us-0.15` | Original: https://alphacephei.com/vosk/models . Studio download: https://github.com/fiddle-app/voice-models (tar repackage used by vosk-browser) | Apache-2.0 on the Alpha Cephei models page. The fiddle-app README also states Apache-2.0. The fiddle-app repository has no LICENSE file of its own. | Fetched at runtime |
| ONNX Runtime Web (Tamil pack) | 1.22.0 | https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ (`ort.wasm.min.js`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm`) | MIT. npm metadata and the onnxruntime v1.22.0 LICENSE. | Fetched at runtime from jsDelivr |
| IndicConformer Tamil (sherpa-onnx int8 export) | revision `a41ba03ed8e489eda5e108cb49099b7c9cf83e8b` of `csndhanasekar/sherpa-onnx-indicconformer-ta-int8` | https://huggingface.co/csndhanasekar/sherpa-onnx-indicconformer-ta-int8 | MIT. The export's Hugging Face card and LICENSE file say "IndicConformer by AI4Bharat, MIT License." The upstream AI4Bharat model card also reports MIT. | Fetched at runtime from Hugging Face |

## Not bundled; optional user-supplied assets

| Name | Version | Source | License | How it is used |
| --- | --- | --- | --- | --- |
| SO-101 arm CAD / OBJ | Upstream STEP files under `STEP/SO101` | https://github.com/TheRobotStudio/SO-ARM100 | Apache-2.0. Confirmed from that repository's `LICENSE` file. The README covers the SO-101 arm. | Not in this repository. Tests mention `SO101_OBJ` as an optional local path. A user who imports those files supplies them. |

## First-party codec and container code

Take One's AAC-LC encoder (`web/aac/`), MP4 muxer (`web/mux/`) and H.264 code (`web/codec/`) are original Blood implementations in this repository. They use published tables from ISO/IEC 14496-3 (AAC Huffman tables), ISO/IEC 14496-12 (ISO base media file format) and ITU-T H.264. Those standards documents are not copied into the repository as third-party libraries. Patent or codec-pool obligations, if any, are separate from the copyright licenses in this file.

The portable 5×7 caption bitmap used by the studio is original Take One data. Apple system fonts and frameworks used by the Mac editor are supplied by macOS and are not redistributed here.

## Compatibility with AGPL-3.0-only

Most items above are MIT, Apache-2.0 or BSD-style and can be used with an AGPL-3.0-only program if their copyright and license notices are kept. The items below need extra care.

### LGPL-2.1 STEP engine (occt-import-js and Open CASCADE)

occt-import-js 0.0.23 and the Open CASCADE 7.6.1 library inside its WebAssembly build are LGPL-2.1. Open CASCADE also publishes an additional permission on top of LGPL-2.1. The studio loads these files from jsDelivr at runtime; they are not checked into this repository.

LGPL-2.1 allows use with AGPL-3.0-only software when the LGPL duties are met. Those duties include keeping the LGPL notices, telling users that the STEP engine is LGPL, and offering the corresponding source of the LGPL library (or a written offer) when the object code is conveyed.

Recommendation: keep the existing LGPL comment in `docs/studio/step-worker.js`, point users at the occt-import-js and OCCT source for version 0.0.23 / 7.6.1, and if Take One ever vendors or self-hosts the `.wasm` file, ship the LGPL license text and a source offer with that build.

### eSpeak NG inside the Kokoro speech pack (GPL-3.0)

`kokoro-js` 1.2.1 depends on `phonemizer` 1.2.1. The phonemizer package is Apache-2.0 and uses eSpeak NG. The pinned `kokoro.web.js` file contains eSpeak NG bindings, so the speech pack that the browser downloads includes GPL-3.0 code.

GPL-3.0 and AGPL-3.0 can be combined. The combined work still has to follow the GPL terms for the eSpeak NG part, including license notices and corresponding source if that JavaScript bundle is redistributed.

Recommendation: treat the runtime speech pack as including GPL-3.0 eSpeak NG, keep Apache-2.0 notices for kokoro-js and phonemizer, and if Take One later vendors `kokoro.web.js`, also ship the GPL-3.0 text and eSpeak NG source (or a source offer) for that build.

### SIL Open Font License fonts

OpenMono subsets are bundled as `.woff2` files. Anton is present as outlined paths in the wordmark SVG. Both fonts stay under the SIL Open Font License 1.1. The OFL is a font license; the font files are not relicensed as AGPL.

Recommendation: keep `docs/fonts/OpenMono-OFL.txt` and `docs/fonts/anton-OFL.txt` with the fonts and the wordmark, and do not sell the font files by themselves.

### CC BY-SA 4.0 speech detector weights

`docs/studio/speech.json` is marked CC BY-SA 4.0 because it was trained on FSDD. Creative Commons allows sharing that material under CC BY-SA 4.0. ShareAlike applies to adaptations of those weights.

Recommendation: keep the attribution and CC BY-SA 4.0 notice on `speech.json`. If the weights are changed, release the adapted weights under CC BY-SA 4.0 as well. FSDD states the license in its README and has no separate LICENSE file; keep a copy of the CC BY-SA 4.0 text with any redistribution of the weights.

### CC BY 4.0 test clip

The Wikimedia fixture must keep credit to Gogerr and the CC BY 4.0 license.

Recommendation: keep [tests/web/fixtures/README.md](tests/web/fixtures/README.md) next to the clip.

### Vosk model rehost without a LICENSE file

The English model is Apache-2.0 at Alpha Cephei. The studio downloads a tar repackage from `fiddle-app/voice-models`, whose README says Apache-2.0 and which has no LICENSE file.

Recommendation: rely on the upstream Apache-2.0 grant for `vosk-model-small-en-us-0.15`, and keep the Alpha Cephei attribution. Prefer adding the Apache-2.0 text next to any future vendored copy of the model.

### IndicConformer Tamil model

The Hugging Face export used by the studio is MIT. The upstream AI4Bharat model is gated on Hugging Face (users accept the host's access conditions) even though the card reports MIT.

Recommendation: keep the MIT notice for the export Take One actually downloads. Users who fetch the original AI4Bharat weights themselves must follow Hugging Face's gate for that repository.

### SF Pro metrics in the Mac editor

`studio/bl/wide.blood` uses advance-width numbers measured from Apple's SF Pro system UI face (the same measurements appear in Bloodshot). Those numbers are not a bundled font file. Apple's font license is not an open-source license.

Recommendation: confirm that redistributing those numeric metrics is allowed, or replace them with metrics from an OFL font before treating the Mac editor as fully clear of Apple font terms.

### ISO and ITU codec tables

The AAC, MP4 and H.264 sources use tables from published standards. Copyright in Take One's code is separate from any patent or codec-pool rules that may apply to encoding or decoding those formats.

Recommendation: keep the standards citations in the codec READMEs, and review codec patent obligations for the countries where Take One is distributed. This notice does not grant any patent license.

### Build-time MIT tools

Blood, Bloodshot, Bloodline and Bloodcast are MIT. Their notices must stay with any copy of those tools. Bloodcast is fetched at build and does not currently have a license file stored in this repository.

Recommendation: keep the existing Bloodline and Bloodshot notices, and copy the Blood and Bloodcast MIT texts into the tree if those tools are ever vendored.

### SO-101 assets

SO-101 CAD is not in this repository. The upstream SO-ARM100 project is Apache-2.0.

Recommendation: if SO-101 meshes are later added to Take One, keep the Apache-2.0 license and attribution from TheRobotStudio/SO-ARM100.

No non-commercial model license was found for the speech, transcription or STEP packs the studio actually loads. No unknown runtime CDN host was found beyond jsDelivr, GitHub and Hugging Face URLs listed above.
