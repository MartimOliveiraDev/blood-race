#!/bin/sh
# Browser build needs --allow-undefined (the page supplies `progress`); the native link rejects that flag,
# and Blood loads every *.blood file in the folder, so the two manifests live in manifests/*.txt.
set -e
cd "$(dirname "$0")"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-wasm-ld}"
cp manifests/wasm.txt package.blood
trap 'cp manifests/native.txt package.blood' EXIT
blood build --target wasm32-unknown-unknown --emit cdylib -o ../../docs/recon.wasm
