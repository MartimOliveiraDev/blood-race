// The same rules in plain JavaScript (recon-core.js), on its own thread.
importScripts('recon-core.js');
self.onmessage = ({ data: { ledger, bank } }) => {
  try {
    self.postMessage({ start: true });
    const t0 = performance.now();
    const r = reconcileV2(new Uint8Array(ledger), new Uint8Array(bank), (...t) => self.postMessage({ tick: t }));
    const ms = performance.now() - t0;
    if (r.status === 0) { const flat = new Uint32Array(r.exceptions.length * 3); r.exceptions.forEach((x, i) => flat.set(x, i * 3)); r.exceptions = flat; self.postMessage({ ms, result: r }, [flat.buffer]); }
    else self.postMessage({ ms, result: r });
  } catch (err) { self.postMessage({ error: String(err.message || err) }); }
};
