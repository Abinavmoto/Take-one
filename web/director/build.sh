#!/bin/sh
set -eu
cd "$(dirname "$0")/src"
export BLOOD_CALLS=off
"${BLOOD:-blood}" build director.port --target wasm32-unknown-unknown --emit cdylib --release -o ../../../docs/studio/blood-director.wasm
chmod 644 ../../../docs/studio/blood-director.wasm
