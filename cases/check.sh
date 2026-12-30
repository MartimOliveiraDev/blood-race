#!/bin/sh
# Usage: cases/check.sh "<engine command>"   e.g. cases/check.sh "engines/blood/recon-bin"
# Runs the 20 hand-written cases, then (if data/ledger.csv exists) checks the 1M-row run is identical to the JS reference.
cd "$(dirname "$0")/.."
CMD="$1"; fail=0
for d in cases/[0-9][0-9]-*; do
  got=$($CMD "$d/ledger.csv" "$d/bank.csv" 2>/dev/null)
  if [ "$got" = "$(cat "$d/expected.json")" ]; then echo "ok   ${d#cases/}"; else echo "FAIL ${d#cases/}"; echo "  got $got"; fail=$((fail+1)); fi
done
if [ -f data/ledger.csv ]; then
  [ -f data/expected-1m.json ] || node cases/js-cli.mjs data/ledger.csv data/bank.csv > data/expected-1m.json 2>/dev/null
  got=$($CMD data/ledger.csv data/bank.csv 2>/dev/null | shasum | cut -c1-16); exp=$(shasum < data/expected-1m.json | cut -c1-16)
  if [ "$got" = "$exp" ]; then echo "ok   1M rows identical to the JS reference"; else echo "FAIL 1M rows differ"; fail=$((fail+1)); fi
fi
[ $fail = 0 ] && echo "ALL PASS" || { echo "$fail FAILING"; exit 1; }
