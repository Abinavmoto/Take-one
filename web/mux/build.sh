#!/bin/sh
set -eu
cd "$(dirname "$0")"
export BLOOD_CALLS=off
"${BLOOD:-blood}" build isom.write --target wasm32-unknown-unknown --emit cdylib --release -o ../../docs/studio/blood-isom.wasm
chmod 644 ../../docs/studio/blood-isom.wasm
