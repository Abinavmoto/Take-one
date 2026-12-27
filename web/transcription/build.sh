#!/bin/sh
set -eu
cd "$(dirname "$0")/src"
export BLOOD_CALLS=off
"${BLOOD:-blood}" build transcript.convert --target wasm32-unknown-unknown --emit cdylib --release -o ../../../docs/studio/blood-transcribe.wasm
chmod 644 ../../../docs/studio/blood-transcribe.wasm
