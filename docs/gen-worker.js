// Builds a fake ledger + bank statement on the visitor's device (seeded, same rules as the Python generator).
self.onmessage = ({ data: { n, seed } }) => {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo));
  const base = Date.UTC(2026, 0, 1), DAY = 86400000;
  const iso = (d) => new Date(base + d * DAY).toISOString().slice(0, 10);
  const amt = (c) => c % 100 ? `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}` : (rnd() < 0.3 ? `${c / 100}` : `${c / 100}.00`);
  const L = ['ref,date,amount\n'], B = ['txid,date,amount,reference\n'];
  let tx = 0;
  const tid = () => 'TX' + String(++tx).padStart(8, '0');
  for (let i = 0; i < n; i++) {
    const ref = 'INV' + String(i).padStart(7, '0');
    const d = ri(0, 360), cents = ri(100, 2000000);
    L.push(`${ref},${iso(d)},${amt(cents)}\n`);
    const r = rnd();
    if (r < 0.005) { if (i % 50000 === 0) self.postMessage({ progress: i / n }); continue; }
    let bd = d, bc = cents, bref = ref;
    if (r < 0.025) bc = cents + (rnd() < 0.5 ? -1 : 1) * ri(1, 500);
    else if (r < 0.04) { bref = ''; bd = d + ri(0, 3); }
    else if (r < 0.05) bd = d + ri(1, 4);
    B.push(`${tid()},${iso(bd)},${amt(bc)},${bref}\n`);
    if (rnd() < 0.005) B.push(`${tid()},${iso(d)},${amt(ri(50, 3000))},FEE\n`);
    if (i % 50000 === 0) self.postMessage({ progress: i / n });
  }
  const enc = new TextEncoder();
  const ledger = enc.encode(L.join('')).buffer, bank = enc.encode(B.join('')).buffer;
  self.postMessage({ ledger, bank }, [ledger, bank]);
};
