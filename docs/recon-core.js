// Reconciliation v2 in plain JavaScript (see SPEC.md). Shared by the JS lane, the page's report and the tests.
/* exported reconcileV2, parseAmount, parseDate, normRef, splitFields, readTable */
'use strict';

const ERR_HEADER = 1, ERR_AMOUNT = 2, ERR_DATE = 3, ERR_QUOTE = 4, ERR_UTF8 = 5, ERR_COLUMNS = 6;
class RecErr { constructor(code) { this.code = code; } }

function isBlank(s) { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c !== 32 && c !== 9) return false; } return true; }
function trimST(s) { let a = 0, b = s.length; while (a < b && (s.charCodeAt(a) === 32 || s.charCodeAt(a) === 9)) a++; while (b > a && (s.charCodeAt(b - 1) === 32 || s.charCodeAt(b - 1) === 9)) b--; return s.slice(a, b); }

function splitFields(line, sep) {
  const out = []; let i = 0; const n = line.length;
  for (;;) {
    while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
    if (i < n && line[i] === '"') {
      let v = ''; i++;
      for (;;) {
        if (i >= n) throw new RecErr(ERR_QUOTE);
        const c = line[i];
        if (c === '"') { if (line[i + 1] === '"') { v += '"'; i += 2; continue; } i++; break; }
        v += c; i++;
      }
      while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
      if (i < n && line[i] !== sep) throw new RecErr(ERR_QUOTE);
      out.push(v);
    } else {
      let j = line.indexOf(sep, i); if (j < 0) j = n;
      out.push(trimST(line.slice(i, j))); i = j;
    }
    if (i >= n) break;
    i++; // skip separator
    if (i >= n) { out.push(''); break; }
  }
  return out;
}

function isDigit(c) { return c >= 48 && c <= 57; }
function allDigits(s) { if (!s.length) return false; for (let i = 0; i < s.length; i++) if (!isDigit(s.charCodeAt(i))) return false; return true; }

function parseAmount(raw) {
  let s = trimST(raw);
  if (!s) throw new RecErr(ERR_AMOUNT);
  let neg = false;
  if (s[0] === '+' || s[0] === '-') { neg = s[0] === '-'; s = s.slice(1); }
  if (!s || !isDigit(s.charCodeAt(0)) || !isDigit(s.charCodeAt(s.length - 1))) throw new RecErr(ERR_AMOUNT);
  let last = -1;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '.' || c === ',') last = i; else if (!isDigit(s.charCodeAt(i))) throw new RecErr(ERR_AMOUNT); }
  let whole = s, dec = '';
  let thou = null; // allowed thousands char
  if (last >= 0) {
    const k = s.length - last - 1;
    if (k === 1 || k === 2) { dec = s.slice(last + 1); whole = s.slice(0, last); thou = s[last] === '.' ? ',' : '.'; }
    else if (k === 3) { thou = s[last]; }
    else throw new RecErr(ERR_AMOUNT);
  }
  let digits = whole;
  if (thou !== null && (whole.includes('.') || whole.includes(','))) {
    const other = thou === '.' ? ',' : '.';
    if (whole.includes(other)) throw new RecErr(ERR_AMOUNT);
    const g = whole.split(thou);
    if (g[0].length < 1 || g[0].length > 3 || !allDigits(g[0])) throw new RecErr(ERR_AMOUNT);
    for (let i = 1; i < g.length; i++) if (g[i].length !== 3 || !allDigits(g[i])) throw new RecErr(ERR_AMOUNT);
    digits = g.join('');
  }
  if (!allDigits(digits) || digits.length > 13) throw new RecErr(ERR_AMOUNT);
  const cents = Number(digits) * 100 + (dec.length === 1 ? Number(dec) * 10 : dec.length === 2 ? Number(dec) : 0);
  return neg ? -cents : cents;
}

function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor((y >= 0 ? y : y - 399) / 400), yoe = y - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function parseDate(raw) {
  const s = trimST(raw);
  let y, m, d;
  if (s.length === 10 && s[4] === '-' && s[7] === '-' && allDigits(s.slice(0, 4)) && allDigits(s.slice(5, 7)) && allDigits(s.slice(8))) { y = +s.slice(0, 4); m = +s.slice(5, 7); d = +s.slice(8); }
  else if (s.length === 10 && (s[2] === '/' || s[2] === '-') && s[5] === s[2] && allDigits(s.slice(0, 2)) && allDigits(s.slice(3, 5)) && allDigits(s.slice(6))) { d = +s.slice(0, 2); m = +s.slice(3, 5); y = +s.slice(6); }
  else throw new RecErr(ERR_DATE);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) throw new RecErr(ERR_DATE);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  if (d > dim) throw new RecErr(ERR_DATE);
  return daysFromCivil(y, m, d);
}

function normRef(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    let c = raw.charCodeAt(i);
    if (c >= 97 && c <= 122) c -= 32;
    if ((c >= 65 && c <= 90) || isDigit(c)) out += String.fromCharCode(c);
  }
  return out;
}

// Yields [lineNo, fields] for data lines; returns column indexes.
function readTable(text, want, onRow) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  let lineNo = 0, pos = 0, sep = ',', cols = null;
  const n = text.length;
  while (pos < n || (pos === n && false)) {
    let e = text.indexOf('\n', pos); if (e < 0) e = n;
    let line = text.slice(pos, e); pos = e + 1; lineNo++;
    if (line.length && line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1);
    if (isBlank(line)) continue;
    if (!cols) {
      sep = line.includes(';') && !line.includes(',') ? ';' : ',';
      let names;
      try { names = splitFields(line, sep).map((x) => x.toLowerCase()); } catch (er) { er.line = lineNo; throw er; }
      cols = want.map((alts) => { for (const a of alts) { const i = names.indexOf(a); if (i >= 0) return i; } return alts.optional ? -1 : -2; });
      if (cols.includes(-2)) { const er = new RecErr(ERR_HEADER); er.line = lineNo; throw er; }
      continue;
    }
    try {
      const f = splitFields(line, sep);
      for (const c of cols) if (c >= 0 && c >= f.length) throw new RecErr(ERR_COLUMNS);
      onRow(lineNo, f, cols);
    } catch (er) { if (er instanceof RecErr) { er.line = lineNo; } throw er; }
  }
  if (!cols) { const er = new RecErr(ERR_HEADER); er.line = 0; throw er; }
}

function reconcileV2(ledgerBytes, bankBytes, report = () => {}) {
  let file = 1;
  try {
    let lt, bt;
    try { lt = new TextDecoder('utf-8', { fatal: true }).decode(ledgerBytes); } catch { const er = new RecErr(ERR_UTF8); er.line = 0; throw er; }
    const ld = [], lc = [], lline = [], used = [];
    const byRef = new Map(), byAmount = new Map();
    readTable(lt, [['ref', 'reference'], ['date'], ['amount']], (lineNo, f, cols) => {
      const c = parseAmount(f[cols[2]]), d = parseDate(f[cols[1]]), r = normRef(f[cols[0]]);
      const i = ld.length;
      ld.push(d); lc.push(c); lline.push(lineNo); used.push(false);
      if (r) { const a = byRef.get(r); if (a) a.push(i); else byRef.set(r, [i]); }
      const b = byAmount.get(c); if (b) b.push(i); else byAmount.set(c, [i]);
      if ((i + 1) % 50000 === 0) report(1, i + 1, 0, 0, 0, 0);
    });
    file = 2;
    try { bt = new TextDecoder('utf-8', { fatal: true }).decode(bankBytes); } catch { const er = new RecErr(ERR_UTF8); er.line = 0; throw er; }
    const counts = [0, 0, 0, 0, 0], exc = [];
    let seen = 0;
    const bankWant = [['reference', 'ref'], ['date'], ['amount']];
    readTable(bt, bankWant, (lineNo, f, cols) => {
      const c = parseAmount(f[cols[2]]), d = parseDate(f[cols[1]]), r = normRef(f[cols[0]]);
      let done = false;
      if (r) {
        const ids = byRef.get(r);
        if (ids) {
          let firstUnused = -1, same = -1;
          for (const i of ids) { if (used[i]) continue; if (firstUnused < 0) firstUnused = i; if (lc[i] === c) { same = i; break; } }
          if (same >= 0) { used[same] = true; counts[0]++; done = true; }
          else if (firstUnused >= 0) { used[firstUnused] = true; counts[1]++; exc.push([1, lineNo, lline[firstUnused]]); done = true; }
        }
      }
      if (!done) {
        let best = -1, bestGap = 4;
        const ids = byAmount.get(c);
        if (ids) for (const j of ids) { if (used[j]) continue; const g = Math.abs(ld[j] - d); if (g < bestGap) { bestGap = g; best = j; if (g === 0) break; } }
        if (best >= 0) { used[best] = true; counts[2]++; exc.push([2, lineNo, lline[best]]); }
        else { counts[3]++; exc.push([3, lineNo, 0]); }
      }
      if (++seen % 50000 === 0) report(2, seen, counts[0], counts[1], counts[2], counts[3]);
    });
    for (let i = 0; i < used.length; i++) if (!used[i]) { counts[4]++; exc.push([4, 0, lline[i]]); }
    return { status: 0, counts, exceptions: exc };
  } catch (er) {
    if (er instanceof RecErr) return { status: 1, file, line: er.line ?? 0, code: er.code };
    throw er;
  }
}

if (typeof module !== 'undefined') module.exports = { reconcileV2, parseAmount, parseDate, normRef, splitFields, RecErr };
