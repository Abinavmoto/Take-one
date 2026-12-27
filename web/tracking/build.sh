#!/bin/sh
set -eu
cd "$(dirname "$0")/src"
export BLOOD_CALLS=off
"${BLOOD:-blood}" build tracking.covryn --target wasm32-unknown-unknown --emit cdylib --release -o ../../../docs/studio/blood-tracking.wasm
chmod 644 ../../../docs/studio/blood-tracking.wasm
