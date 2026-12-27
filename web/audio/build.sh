#!/bin/sh
set -eu
cd "$(dirname "$0")/voice"
export BLOOD_CALLS=off
"${BLOOD:-blood}" build speech.score --target wasm32-unknown-unknown --emit cdylib --release -o ../../../docs/studio/blood-speech.wasm
