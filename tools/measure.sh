#!/bin/bash
# Measures every engine the same way and writes stats.json. Needs data/ (tools/check-all.sh) and built engines (tools/build.sh).
set -u
cd "$(dirname "$0")/.."
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-wasm-ld}"
L=data/ledger.csv; B=data/bank.csv
now() { python3 -c 'import time;print(time.perf_counter())'; }
secs() { local t0; t0=$(now); "$@" >/dev/null 2>&1; local rc=$?; python3 -c "print(round($(now)-$t0,2))"; return $rc; }
median_ms() { # command... -> median of 5 runs of the engine's own ms= (stderr)
  local v=(); for i in 1 2 3 4 5; do v+=($("$@" 2>&1 >/dev/null | sed -n 's/^ms=//p')); done
  printf '%s\n' "${v[@]}" | sort -n | sed -n 3p; }
loc() { grep -vE '^\s*(//|#|$)' "$@" | wc -l | tr -d ' '; }
gz() { gzip -9 -c "$1" | wc -c | tr -d ' '; }
sz() { stat -f %z "$1"; }

echo "== correctness (20 cases + 1M identity)"
c_blood=$(cases/check.sh "engines/blood/recon-bin" | tail -1)
c_rust=$(cases/check.sh "engines/rust/target/release/native" | tail -1)
c_js=$(cases/check.sh "node cases/js-cli.mjs" | tail -1)
c_py=$(cases/check.sh "python3 engines/python/recon2.py" | tail -1)
echo "blood: $c_blood | rust: $c_rust | js: $c_js | python: $c_py"

echo "== Blood builds"
BLOOD_COLD_DB=$(mktemp -d)
b_clean=$( (cd engines/blood && BLOOD_DB=$BLOOD_COLD_DB secs blood build -o "$BLOOD_COLD_DB/recon-cold") ); rm -rf "$BLOOD_COLD_DB"
b_warm=$( (cd engines/blood && secs blood build -o recon-bin) )
sed -i '' 's/let best_gap: i64 = 4/let best_gap: i64 = 5/' engines/blood/main.blood
b_check1=$( (cd engines/blood && secs blood check) ); b_inc=$( (cd engines/blood && secs blood build -o recon-bin) )
sed -i '' 's/let best_gap: i64 = 5/let best_gap: i64 = 4/' engines/blood/main.blood
(cd engines/blood && blood build -o recon-bin >/dev/null 2>&1)
b_test=$( (cd engines/blood && secs blood test) )
b_wasm=$(secs engines/blood/build-wasm.sh)

echo "== Rust builds"
(cd engines/rust && cargo clean >/dev/null 2>&1)
r_clean=$( (cd engines/rust && secs cargo build --release) )
r_warm=$( (cd engines/rust && secs cargo build --release) )
sed -i '' 's/let mut best_gap = 4;/let mut best_gap = 5;/' engines/rust/src/lib.rs
r_check1=$( (cd engines/rust && secs cargo check) ); r_inc=$( (cd engines/rust && secs cargo build --release) )
sed -i '' 's/let mut best_gap = 5;/let mut best_gap = 4;/' engines/rust/src/lib.rs
(cd engines/rust && cargo build --release >/dev/null 2>&1)
r_test=$( (cd engines/rust && secs cargo test --release) )
r_wasm=$( (cd engines/rust && secs cargo build --release --lib --target wasm32-unknown-unknown) )

echo "== native run time (median of 5, ms, 1M rows)"
t_blood=$(median_ms engines/blood/recon-bin $L $B)
t_rust=$(median_ms engines/rust/target/release/native $L $B)
t_js=$(median_ms node cases/js-cli.mjs $L $B)
t_py=$(median_ms python3 engines/python/recon2.py $L $B)

python3 - "$@" <<EOF
import json
s = {
 "correctness": {"blood": "$c_blood", "rust": "$c_rust", "javascript": "$c_js", "python": "$c_py"},
 "lines_of_code": {"blood": $(loc engines/blood/main.blood), "rust": $(loc engines/rust/src/lib.rs), "javascript": $(loc docs/recon-core.js), "python": $(loc engines/python/recon2.py)},
 "native_ms_median5": {"blood": $t_blood, "rust": $t_rust, "javascript_node": $t_js, "python": $t_py},
 "build_s": {
   "blood": {"clean": $b_clean, "no_change": $b_warm, "check_after_1_line": $b_check1, "rebuild_after_1_line": $b_inc, "tests": $b_test, "wasm": $b_wasm},
   "rust": {"clean": $r_clean, "no_change": $r_warm, "check_after_1_line": $r_check1, "rebuild_after_1_line": $r_inc, "tests": $r_test, "wasm": $r_wasm}},
 "sizes_bytes": {
   "blood": {"native": $(sz engines/blood/recon-bin), "wasm": $(sz docs/recon.wasm), "wasm_gzip": $(gz docs/recon.wasm)},
   "rust": {"native": $(sz engines/rust/target/release/native), "wasm": $(sz engines/rust/target/wasm32-unknown-unknown/release/recon.wasm), "wasm_gzip": $(gz engines/rust/target/wasm32-unknown-unknown/release/recon.wasm)}},
 "toolchain_disk": {"blood": "$(du -sh "$(dirname "$(command -v blood)")" | cut -f1)", "rust": "$(du -sh ~/.rustup | cut -f1)", "llvm_lld_for_blood_wasm": "see stats.md"},
}
json.dump(s, open("stats.json", "w"), indent=1)
print(json.dumps(s, indent=1))
EOF
