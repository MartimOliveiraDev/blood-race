// Runs a WebAssembly engine (Blood or Rust) on its own thread, streaming progress (SPEC.md interface).
const ENGINES = { blood: { file: 'recon.wasm', fn: 'reconcile' }, rust: { file: 'rust.wasm', fn: 'reconcile_c' } };
const mods = {};
function lines(u) { let n = 0; for (let i = 0; i < u.length; i++) if (u[i] === 10) n++; return n + 1; }
self.onmessage = async ({ data: { engine, ledger, bank } }) => {
  try {
    const cfg = ENGINES[engine];
    mods[engine] ??= await WebAssembly.compile(await (await fetch(cfg.file)).arrayBuffer());
    const progress = (phase, done, m, mm, fz, ob) => self.postMessage({ tick: [phase, Number(done), Number(m), Number(mm), Number(fz), Number(ob)] });
    const { exports: e } = await WebAssembly.instantiate(mods[engine], { env: { progress } });
    e.__wasm_call_ctors?.();
    const L = new Uint8Array(ledger), B = new Uint8Array(bank);
    const outLen = 80 + 12 * (lines(L) + lines(B));
    const alloc = (n) => { const p = e.blood_alloc(n, 16) >>> 0; if (!p) throw new Error('not enough memory for these files'); return p; };
    self.postMessage({ start: true });
    const t0 = performance.now();
    const lp = alloc(L.length || 1); new Uint8Array(e.memory.buffer, lp, L.length).set(L);
    const bp = alloc(B.length || 1); new Uint8Array(e.memory.buffer, bp, B.length).set(B);
    const op = alloc(outLen);
    const rc = e[cfg.fn](lp, L.length, bp, B.length, op, outLen);
    const ms = performance.now() - t0;
    if (rc !== 0) throw new Error('engine returned ' + rc);
    const h = [...new BigUint64Array(e.memory.buffer, op, 10)].map(Number);
    if (h[0] !== 0) { self.postMessage({ ms, result: { status: 1, file: h[1], line: h[2], code: h[3] } }); return; }
    const exceptions = new Uint32Array(e.memory.buffer, op + 80, h[9] * 3).slice();
    self.postMessage({ ms, result: { status: 0, counts: h.slice(4, 9), exceptions } }, [exceptions.buffer]);
  } catch (err) { self.postMessage({ error: String(err.message || err) }); }
};
