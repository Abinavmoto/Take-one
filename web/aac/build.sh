#!/bin/sh
set -eu
cd "$(dirname "$0")"
export BLOOD_CALLS=off
"${BLOOD:-blood}" build aac.encode --target wasm32-unknown-unknown --emit cdylib --release -o ../../docs/studio/blood-aac.wasm
chmod 644 ../../docs/studio/blood-aac.wasm
