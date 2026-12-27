#!/bin/sh
set -eu
cd "$(dirname "$0")"
export BLOOD_CALLS=off
mkdir -p target
out="$PWD/target/blood-avc.wasm"
(
    cd src
    "${BLOOD:-blood}" build takeavc.avc_encode --target wasm32-unknown-unknown --emit cdylib --release -o "$out"
)
cp "$out" ../../docs/studio/blood-avc.wasm
chmod 644 ../../docs/studio/blood-avc.wasm
