const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

const LABELS = [['Matched', '--match'], ['Amount differs', '--differs'], ['No reference, matched', '--noref'], ['Only in bank', '--unmatched'], ['Only in ledger', '--unmatched']];
const BLOOD = { worker: 'wasm-worker.js', engine: 'blood', name: 'Blood' };
const OPPONENTS = {
  rust: { worker: 'wasm-worker.js', engine: 'rust', chip: 'WebAssembly', name: 'Rust' },
  js: { worker: 'js-worker.js', engine: 'js', chip: 'built into your browser', name: 'JavaScript' },
};
const ERRORS = { 1: 'the header is missing a required column', 2: "an amount isn't a valid number", 3: "a date isn't a valid date", 4: 'a quoted field is broken', 5: "the file isn't valid UTF-8 text", 6: 'a line has too few columns' };
const FILES = { 1: 'Ledger', 2: 'Bank statement' };
const errText = (r) => `${FILES[r.file]}${r.line ? ', line ' + fmt(r.line) : ''}: ${ERRORS[r.code] || 'unreadable'}.`;

let data = null;
const csv = { ledger: null, bank: null };
let size = 1000000, racing = false;

// ---------------- data ----------------
function countLines(buf) { const u = new Uint8Array(buf); let n = 0; for (let i = 0; i < u.length; i++) if (u[i] === 10) n++; if (u.length && u[u.length - 1] !== 10) n++; return Math.max(0, n - 1); }
function status(text, kind = '') { const s = $('dataStatus'); s.textContent = text; s.className = 'data-status ' + kind; }
function canRace(ok) { $('go').disabled = !ok || racing; }
const took = (ms) => ms < 1000 ? fmt(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s';

let gen;
function generate(n) {
  data = null; canRace(false);
  gen?.terminate(); gen = new Worker('gen-worker.js');
  status(`Building ${fmt(n)} rows…`);
  const t0 = performance.now();
  gen.onmessage = ({ data: m }) => {
    if (m.progress !== undefined) { status(`Building ${fmt(n)} rows… ${Math.round(m.progress * 100)}%`); return; }
    data = { ledger: m.ledger, bank: m.bank, rows: { l: countLines(m.ledger), b: countLines(m.bank) }, label: 'fake data' };
    const mb = (m.ledger.byteLength + m.bank.byteLength) / 1048576;
    status(`Ready · ledger ${fmt(data.rows.l)} rows · bank ${fmt(data.rows.b)} rows · ${mb.toFixed(0)} MB, built in ${took(performance.now() - t0)}`, 'ready');
    gen.terminate(); gen = null; canRace(true);
  };
  gen.postMessage({ n, seed: 42 });
}
async function useCsv() {
  data = null; canRace(false);
  if (!csv.ledger || !csv.bank) { status(csv.ledger || csv.bank ? 'Now choose the other file.' : 'Choose both files to continue.'); return; }
  const [ledger, bank] = await Promise.all([csv.ledger.arrayBuffer(), csv.bank.arrayBuffer()]);
  data = { ledger, bank, rows: { l: countLines(ledger), b: countLines(bank) }, label: 'your files' };
  status(`Ready · ledger ${fmt(data.rows.l)} rows · bank ${fmt(data.rows.b)} rows · stays on your device`, 'ready');
  canRace(true);
}
document.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => {
  if (racing) return;
  const src = b.dataset.src;
  document.querySelectorAll('[data-src]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  $('paneGen').hidden = src !== 'gen'; $('paneCsv').hidden = src !== 'csv';
  src === 'gen' ? generate(size) : useCsv();
}));
document.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => {
  if (racing) return;
  size = Number(b.dataset.n);
  document.querySelectorAll('[data-n]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  generate(size);
}));
document.querySelectorAll('.drop input').forEach((inp) => {
  const drop = inp.closest('.drop');
  const take = (file) => { if (!file) return; csv[inp.dataset.kind] = file; drop.classList.add('ok'); drop.querySelector('.file').textContent = `${file.name} · ${(file.size / 1048576).toFixed(1)} MB`; useCsv(); };
  inp.addEventListener('change', () => take(inp.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); });
});
$('sample').addEventListener('click', (e) => {
  e.preventDefault();
  const files = {
    'ledger-example.csv': 'ref,date,amount\nINV1001,2026-03-02,1250.00\nINV1002,2026-03-03,89.90\nINV1003,2026-03-05,300\nINV1004,2026-03-09,42.5\n',
    'bank-example.csv': 'txid,date,amount,reference\nTX1,2026-03-02,1250.00,INV1001\nTX2,2026-03-04,89.95,INV1002\nTX3,2026-03-07,300.00,\nTX4,2026-03-10,7.50,FEE\n',
  };
  for (const [name, text] of Object.entries(files)) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
});
$('opponent').addEventListener('change', () => {
  const o = OPPONENTS[$('opponent').value];
  $('chipB').textContent = o.chip; $('laneB').dataset.lang = $('opponent').value;
  resetLane('B'); $('verdict').hidden = true;
  document.title = `Blood vs ${o.name}: reconcile a bank statement in your browser`;
});

// ---------------- lanes ----------------
const W = 120, H = 36, N = W * H;
const order = (() => { const a = [...Array(N).keys()]; let s = 7; for (let i = N - 1; i > 0; i--) { s = (s * 1103515245 + 12345) & 0x7fffffff; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; })();

function resetLane(k) {
  $('ms' + k).textContent = '0';
  $('stage' + k).textContent = 'Waiting to start'; $('pct' + k).textContent = '';
  $('bar' + k).style.width = '0';
  $('lane' + k).classList.remove('winner');
  $('tape' + k).getContext('2d').clearRect(0, 0, W, H);
  $('counts' + k).innerHTML = LABELS.map(([l, c], i) => `<dt><i style="background:var(${c});${i === 4 ? 'opacity:.5' : ''}"></i>${l}</dt><dd>–</dd>`).join('');
}
function setCounts(k, c) { $('counts' + k).querySelectorAll('dd').forEach((dd, i) => { dd.textContent = c[i] === null ? '–' : fmt(c[i]); }); }

// Each square of the tape stands for an equal share of ledger rows; squares fill in a fixed scattered order.
class Painter {
  constructor(k, rows) {
    this.ctx = $('tape' + k).getContext('2d'); this.rows = rows;
    this.ledgerCells = 0; this.colored = 0; this.prev = [0, 0, 0];
    this.colors = [css('--match'), css('--differs'), css('--noref')]; this.ledgerCol = css('--ledger');
  }
  cell(i, col) { const p = order[i]; this.ctx.fillStyle = col; this.ctx.fillRect(p % W, (p / W) | 0, 1, 1); }
  ledger(done) { const upto = Math.min(N, Math.round(done / this.rows.l * N)); for (let i = this.ledgerCells; i < upto; i++) this.cell(i, this.ledgerCol); this.ledgerCells = Math.max(this.ledgerCells, upto); }
  match(m, mm, fz) {
    this.ledger(this.rows.l);
    const now = [m, mm, fz], delta = now.map((v, i) => v - this.prev[i]); this.prev = now;
    const upto = Math.min(N, Math.round((m + mm + fz) / this.rows.l * N)), cells = upto - this.colored;
    if (cells <= 0) return;
    const tot = delta[0] + delta[1] + delta[2] || 1, pick = [];
    delta.forEach((d, i) => { for (let q = 0; q < Math.round(d / tot * cells); q++) pick.push(this.colors[i]); });
    while (pick.length < cells) pick.push(this.colors[0]);
    for (let q = pick.length - 1; q > 0; q--) { const j = (q * 7919) % (q + 1); [pick[q], pick[j]] = [pick[j], pick[q]]; }
    for (let q = 0; q < cells; q++) this.cell(this.colored + q, pick[q]);
    this.colored = upto;
  }
  finish(c) {
    this.match(c[0], c[1], c[2]);
    this.ctx.globalAlpha = .55; const un = css('--unmatched');
    for (let i = this.colored; i < N; i++) this.cell(i, un);
    this.ctx.globalAlpha = 1;
  }
}

function runLane(k, spec) {
  return new Promise((resolve) => {
    const w = new Worker(spec.worker), rows = data.rows, paint = new Painter(k, rows), total = rows.l + rows.b;
    $('stage' + k).textContent = 'Loading the engine…';
    let t0 = 0, live = false;
    const tick = () => { if (!live) return; $('ms' + k).textContent = fmt(performance.now() - t0); requestAnimationFrame(tick); };
    const progress = (done) => { const p = Math.min(1, done / total); $('bar' + k).style.width = (p * 100) + '%'; $('pct' + k).textContent = Math.round(p * 100) + '%'; };
    w.onmessage = ({ data: m }) => {
      if (m.start) { t0 = performance.now(); live = true; requestAnimationFrame(tick); $('stage' + k).textContent = 'Reading the ledger'; setCounts(k, [0, 0, 0, 0, null]); return; }
      if (m.tick) {
        const [phase, done, mt, mm, fz, ob] = m.tick;
        if (phase === 1) { $('stage' + k).textContent = `Reading the ledger · ${fmt(done)}`; progress(done); paint.ledger(done); }
        else { $('stage' + k).textContent = `Matching bank lines · ${fmt(done)}`; progress(rows.l + done); paint.match(mt, mm, fz); setCounts(k, [mt, mm, fz, ob, null]); }
        return;
      }
      live = false; w.terminate();
      if (m.error) { $('stage' + k).textContent = 'Error: ' + m.error; resolve({ error: m.error }); return; }
      $('ms' + k).textContent = fmt(m.ms);
      const r = m.result;
      if (r.status !== 0) { $('stage' + k).textContent = 'Stopped · ' + errText(r); resolve({ ms: m.ms, result: r }); return; }
      $('stage' + k).textContent = 'Done'; progress(total);
      setCounts(k, r.counts); paint.finish(r.counts);
      resolve({ ms: m.ms, result: r, counts: r.counts });
    };
    w.onerror = (e) => { live = false; $('stage' + k).textContent = 'Error: ' + e.message; resolve({ error: e.message }); };
    w.postMessage({ engine: spec.engine, ledger: data.ledger.slice(0), bank: data.bank.slice(0) });
  });
}

$('go').addEventListener('click', async () => {
  if (!data || racing) return;
  racing = true; canRace(false);
  const opp = OPPONENTS[$('opponent').value];
  $('opponent').disabled = true;
  ['A', 'B'].forEach(resetLane);
  $('verdict').hidden = true; $('go').textContent = 'Racing…';
  let a, b;
  $('report').hidden = true;
  if ($('sequential').checked) { a = await runLane('A', BLOOD); b = await runLane('B', opp); }
  else [a, b] = await Promise.all([runLane('A', BLOOD), runLane('B', opp)]);
  racing = false; canRace(true); $('go').textContent = 'Race again'; $('opponent').disabled = false;

  const v = $('verdict'); v.hidden = false;
  if (a.error || b.error) { v.innerHTML = `<p class="big">Something went wrong</p><p class="small">${a.error || b.error}</p>`; return; }
  if (a.result.status !== 0 || b.result.status !== 0) {
    const r = a.result.status !== 0 ? a.result : b.result;
    const agree = JSON.stringify(a.result) === JSON.stringify(b.result);
    v.innerHTML = `<p class="big">These files can't be reconciled as they are.</p><p class="small">${errText(r)} ${agree ? 'Both engines stopped at the same place.' : '<span class="bad">The engines disagree about the problem.</span>'}</p>`;
    return;
  }
  const ea = a.result.exceptions, eb = b.result.exceptions;
  const same = a.counts.every((x, i) => x === b.counts[i]) && ea.length === eb.length && ea.every((x, i) => x === eb[i]);
  lastRun = { exceptions: ea, counts: a.counts };
  const [wk, wn, wms, lms, ln] = a.ms <= b.ms ? ['A', 'Blood', a.ms, b.ms, opp.name] : ['B', opp.name, b.ms, a.ms, 'Blood'];
  const ratio = lms / wms;
  if (ratio >= 1.05) $('lane' + wk).classList.add('winner');
  const exceptions = a.counts[1] + a.counts[2] + a.counts[3] + a.counts[4];
  const tiny = Math.max(a.ms, b.ms) < 25;
  if (tiny) $('lane' + wk).classList.remove('winner');
  const headline = tiny ? 'Both finished in a few milliseconds: too small a file to compare speed.'
    : ratio < 1.05 ? `A dead heat: ${fmt(a.ms)} ms against ${fmt(b.ms)} ms.` : `${wn} finished ${ratio.toFixed(1)}× faster than ${ln}.`;
  v.innerHTML = `<p class="big">${headline}</p>
    <p class="small">${same ? '<span class="ok">Same result, line by line</span>' : '<span class="bad">The results differ</span>'}: ${fmt(a.counts[0])} matched and ${fmt(exceptions)} to check, in ${fmt(data.rows.l)} ledger rows of ${data.label}.</p>`;
  $('report').hidden = !(same && ea.length);
});

// ---------------- exceptions report ----------------
let lastRun = null;
function tableOf(buf) {
  let text = new TextDecoder().decode(buf);
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const lines = text.split('\n').map((l) => l.endsWith('\r') ? l.slice(0, -1) : l);
  const hi = lines.findIndex((l) => l.trim());
  const header = lines[hi], sep = header.includes(';') && !header.includes(',') ? ';' : ',';
  const names = splitFields(header, sep).map((x) => x.toLowerCase());
  const col = (...alts) => { for (const a of alts) { const i = names.indexOf(a); if (i >= 0) return i; } return -1; };
  return { lines, sep, ref: col('ref', 'reference'), date: col('date'), amount: col('amount'), txid: col('txid') };
}
const csvCell = (v) => /[",\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
$('report').addEventListener('click', () => {
  if (!lastRun) return;
  const L = tableOf(data.ledger), B = tableOf(data.bank);
  const get = (t, n) => { if (!n) return null; const f = splitFields(t.lines[n - 1], t.sep); return { ref: f[t.ref] ?? '', date: f[t.date] ?? '', amount: f[t.amount] ?? '', txid: t.txid >= 0 ? f[t.txid] ?? '' : '' }; };
  const KIND = { 1: 'Amount differs', 2: 'Matched by amount and date (no reference)', 3: 'Only in bank statement', 4: 'Only in ledger' };
  const out = ['type,bank_line,bank_txid,bank_date,bank_amount,bank_reference,ledger_line,ledger_ref,ledger_date,ledger_amount,difference'];
  const e = lastRun.exceptions;
  for (let i = 0; i < e.length; i += 3) {
    const b = get(B, e[i + 1]), l = get(L, e[i + 2]);
    let diff = '';
    if (b && l) { try { const d = parseAmount(b.amount) - parseAmount(l.amount); diff = (d < 0 ? '-' : '') + (Math.abs(d) / 100).toFixed(2); } catch {} }
    out.push([KIND[e[i]], e[i + 1] || '', b?.txid ?? '', b?.date ?? '', b?.amount ?? '', b?.ref ?? '', e[i + 2] || '', l?.ref ?? '', l?.date ?? '', l?.amount ?? '', diff].map(csvCell).join(','));
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out.join('\n') + '\n'], { type: 'text/csv' }));
  a.download = 'reconciliation-exceptions.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

['A', 'B'].forEach(resetLane);
// Phones: start smaller (1M rows is ~68 MB copied to two engines).
if (matchMedia('(max-width: 720px)').matches || (navigator.deviceMemory && navigator.deviceMemory <= 4)) {
  size = 100000;
  document.querySelectorAll('[data-n]').forEach((x) => x.setAttribute('aria-checked', String(Number(x.dataset.n) === size)));
}
generate(size);
