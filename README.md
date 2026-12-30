# Blood vs Rust vs JavaScript: reconciling a bank statement

**Live:** https://martimoliveiradev.github.io/blood-race/ · race the engines on your own device, with fake data or your own CSVs (nothing is uploaded).

[Blood](https://github.com/anomalyco/blood) is a programming language released in December 2026, aimed at AI coding agents.
I wanted to see how it does on work I know from banking: matching every line of a bank statement
against a company's ledger. The same rules are implemented in Blood, Rust, JavaScript and Python,
and all of them must produce identical results.

## Results (1,000,000 ledger rows, MacBook Air, Apple silicon)

| | Blood 0.0.28 | Rust 1.101 | JavaScript | Python 3 |
|---|---|---|---|---|
| Run, native (median of 5) | 642 ms | 473 ms | 2,267 ms (Node) | 7,736 ms |
| Run, Chrome (median of 3) | 1,028 ms | 738 ms | 2,067 ms | – |
| Clean build | 0.97 s | 3.58 s | – | – |
| Rebuild after a 1-line change | 0.58 s | 3.08 s | – | – |
| WebAssembly (gzipped) | 47 KB (19 KB) | 50 KB (19 KB) | – | – |

Short version: Rust runs the job ~1.4× faster, Blood is ~2× faster than JavaScript and builds 4–6× faster
than Rust. Full numbers and notes: [stats.md](stats.md).

## What it does (and doesn't)

The rules are in [SPEC.md](SPEC.md): match by reference first, then by the same amount within ±3 days
(closest date wins); amounts to integer cents without floating point. Input handling covers CRLF, BOM,
`;` or `,` separators, quoted fields, Portuguese amounts (`1.234,56`), negative amounts, three date
formats and repeated references; broken files stop with the exact file, line and reason.

It is a benchmark, not reconciliation software: no split payments (1-to-many), tolerances,
multi-currency, or CAMT.053 / MT940.

## Correctness

- `cases/`: 20 hand-written edge cases with expected results, written before the engines were checked.
- Every engine passes all 20 and gives line-by-line identical output to the JavaScript reference on the
  1M-row file. The Blood and Rust engines were also cross-checked against it on thousands of random messy files.

## Repository

```
docs/             the web page (GitHub Pages); docs/recon-core.js is the JavaScript engine
engines/blood/    Blood engine (main.blood), native CLI + WebAssembly export
engines/rust/     Rust engine (std only), native CLI + WebAssembly export
engines/python/   Python engine, used for the native timings
cases/            20 edge cases, check.sh, js-cli.mjs
tools/            gen.py (fake data), build.sh, check-all.sh, measure.sh
```

Reproduce: install Blood 0.0.28, LLVM `wasm-ld` and Rust (with `wasm32-unknown-unknown`), then
`tools/build.sh && tools/check-all.sh && tools/measure.sh`.

## Notes

- The Blood and Rust engines were written by an AI coding agent (Claude) from the same spec, which is the
  use case Blood is designed for. The Blood one hit two compile errors on the way; the Rust one none.
  The Rust version was tuned for fewer allocations (about 1,170 → 550 ms); JavaScript and Python are plain.
- Blood is pre-alpha. Its own docs say not to use it in production; its cryptography is unaudited.
- Fake data only. MIT licence.

Made by Martim Oliveira.
