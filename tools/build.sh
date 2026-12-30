#!/bin/sh
# Builds every engine. Needs: blood 0.0.28 on PATH, wasm-ld (LLVM lld), Rust with the wasm32-unknown-unknown target.
set -e
cd "$(dirname "$0")/.."
(cd engines/blood && blood build -o recon-bin && ./build-wasm.sh)
(cd engines/rust && cargo build --release && cargo build --release --lib --target wasm32-unknown-unknown)
cp engines/rust/target/wasm32-unknown-unknown/release/recon.wasm docs/rust.wasm
echo "built: engines/blood/recon-bin, engines/rust/target/release/native, docs/recon.wasm, docs/rust.wasm"
