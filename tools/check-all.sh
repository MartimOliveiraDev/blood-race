#!/bin/sh
# Generates the 1M-row data (once) and checks all four engines against the cases.
set -e
cd "$(dirname "$0")/.."
[ -f data/ledger.csv ] || { mkdir -p data && python3 tools/gen.py 1000000 data; }
for e in "engines/blood/recon-bin" "engines/rust/target/release/native" "node cases/js-cli.mjs" "python3 engines/python/recon2.py"; do
  echo "== $e"; cases/check.sh "$e" | tail -2
done
