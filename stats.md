# Blood vs Rust vs JavaScript vs Python: reconciliation benchmark stats (2026-12-30)

Machine: MacBook Air (Apple silicon), macOS. Data: 1,000,000 ledger rows + 1,000,157 bank rows (fake, seed 42; native runs use the Python-generated file with 1,000,132 bank rows).
Spec: SPEC.md v2. Correctness: all four engines pass 20 hand-written edge cases and give line-by-line identical output on the 1M file (tools/check-all.sh).
Raw numbers: stats.json (from tools/measure.sh).

| | Blood 0.0.28 | Rust 1.101 | JavaScript | Python 3 |
|---|---|---|---|---|
| Native run, median of 5 | 642 ms | 473 ms | 2,267 ms (Node 22) | 7,736 ms |
| Browser run, Chrome, median of 3 (sequential) | 1,028 ms | 738 ms | 2,067 ms | – |
| Clean build (cold cache) | 0.97 s | 3.58 s | – | – |
| Rebuild after a 1-line change | 0.58 s | 3.08 s | – | – |
| Type-check after a 1-line change | 0.10 s | 0.19 s | – | – |
| Unit tests | 1.07 s | 7.14 s (release) | – | – |
| WebAssembly module / gzip | 47,414 B / 19,183 B | 50,273 B / 19,001 B | – | – |
| Native binary | 218,998 B | 416,080 B | – | – |
| Lines of code (non-blank, incl. tests) | 672 | 415 | 164 | 152 |
| Toolchain on disk | 248 MB (+1.6 GB Homebrew LLVM/lld for wasm) | 1.4 GB | – | – |
| Compile errors while an AI agent wrote v2 | 2 failed checks (tuple pattern in `is`, `??` semantics) | 0 | – | – |

Notes
- Blood and Rust v2 were written by Claude subagents from SPEC.md; both used allocation-conscious idiomatic code (reused field buffers). Rust went 1,170 → 550 ms through such changes; Blood's first version already reused buffers. JS and Python are plain.
- Blood `blood build` caches by content: a no-change build is near-instant, so "clean" uses a fresh `--db` store.
- v1 (simpler rules, same day): Blood native ~520 ms vs Rust ~545 ms (tie); browser Rust 1.2–1.3× faster.
- Video claims not reproduced: "7 s vs 0.08 s" check times are for million-line codebases; README's smaller-than-Rust wasm holds raw (47 vs 50 KB) but not gzipped (19.2 vs 19.0 KB).
