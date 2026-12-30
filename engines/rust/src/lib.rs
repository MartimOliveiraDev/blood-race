//! Reconciliation v2 in plain Rust (std only). Follows SPEC.md and mirrors site/recon-core.js step by step.
use std::borrow::{Borrow, Cow};
use std::collections::hash_map::Entry;
use std::collections::HashMap;
use std::hash::Hash;

pub const ERR_HEADER: u32 = 1;
pub const ERR_AMOUNT: u32 = 2;
pub const ERR_DATE: u32 = 3;
pub const ERR_QUOTE: u32 = 4;
pub const ERR_UTF8: u32 = 5;
pub const ERR_COLUMNS: u32 = 6;

/// Result of a run: either the first error, or the counts and the exception list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Error { file: u32, line: u64, code: u32 },
    Done { counts: [u64; 5], exceptions: Vec<[u32; 3]> },
}

impl Outcome {
    /// The same text as JavaScript `JSON.stringify` of the reference result.
    pub fn to_json(&self) -> String {
        match self {
            Outcome::Error { file, line, code } => {
                format!("{{\"status\":1,\"file\":{file},\"line\":{line},\"code\":{code}}}")
            }
            Outcome::Done { counts, exceptions } => {
                let c: Vec<String> = counts.iter().map(|v| v.to_string()).collect();
                let e: Vec<String> = exceptions.iter().map(|x| format!("[{},{},{}]", x[0], x[1], x[2])).collect();
                format!("{{\"status\":0,\"counts\":[{}],\"exceptions\":[{}]}}", c.join(","), e.join(","))
            }
        }
    }
}

fn is_st(c: u8) -> bool {
    c == b' ' || c == b'\t'
}

fn trim_st(s: &[u8]) -> &[u8] {
    let mut a = 0;
    let mut b = s.len();
    while a < b && is_st(s[a]) { a += 1; }
    while b > a && is_st(s[b - 1]) { b -= 1; }
    &s[a..b]
}

fn all_digits(s: &[u8]) -> bool {
    !s.is_empty() && s.iter().all(u8::is_ascii_digit)
}

fn digits_value(s: &[u8]) -> i64 {
    s.iter().fold(0i64, |acc, &c| acc * 10 + i64::from(c - b'0'))
}

/// Splits one line into fields. Err carries the error code (always 4).
pub fn split_fields(line: &[u8], sep: u8) -> Result<Vec<Cow<'_, [u8]>>, u32> {
    let mut out = Vec::new();
    split_fields_into(line, sep, &mut out)?;
    Ok(out)
}

/// `split_fields` into a caller-owned vector (cleared first), so the row loop reuses one buffer.
/// Unquoted fields borrow from the line; only quoted fields allocate.
fn split_fields_into<'t>(line: &'t [u8], sep: u8, out: &mut Vec<Cow<'t, [u8]>>) -> Result<(), u32> {
    out.clear();
    let n = line.len();
    let mut i = 0;
    loop {
        while i < n && is_st(line[i]) { i += 1; }
        if i < n && line[i] == b'"' {
            let mut v = Vec::new();
            i += 1;
            loop {
                if i >= n { return Err(ERR_QUOTE); }
                let c = line[i];
                if c == b'"' {
                    if i + 1 < n && line[i + 1] == b'"' { v.push(b'"'); i += 2; continue; }
                    i += 1;
                    break;
                }
                v.push(c);
                i += 1;
            }
            while i < n && is_st(line[i]) { i += 1; }
            if i < n && line[i] != sep { return Err(ERR_QUOTE); }
            out.push(Cow::Owned(v));
        } else {
            let j = line[i..].iter().position(|&c| c == sep).map_or(n, |p| i + p);
            out.push(Cow::Borrowed(trim_st(&line[i..j])));
            i = j;
        }
        if i >= n { break; }
        i += 1; // skip separator
        if i >= n { out.push(Cow::Borrowed(&line[n..])); break; }
    }
    Ok(())
}

/// Amount to integer cents. Err carries error code 2.
pub fn parse_amount(raw: &[u8]) -> Result<i64, u32> {
    let mut s = trim_st(raw);
    if s.is_empty() { return Err(ERR_AMOUNT); }
    let mut neg = false;
    if s[0] == b'+' || s[0] == b'-' { neg = s[0] == b'-'; s = &s[1..]; }
    if s.is_empty() || !s[0].is_ascii_digit() || !s[s.len() - 1].is_ascii_digit() { return Err(ERR_AMOUNT); }
    let mut last = None;
    for (i, &c) in s.iter().enumerate() {
        if c == b'.' || c == b',' { last = Some(i); } else if !c.is_ascii_digit() { return Err(ERR_AMOUNT); }
    }
    let mut whole = s;
    let mut dec: &[u8] = &[];
    let mut thou = None; // allowed thousands character
    if let Some(last) = last {
        let k = s.len() - last - 1;
        match k {
            1 | 2 => {
                dec = &s[last + 1..];
                whole = &s[..last];
                thou = Some(if s[last] == b'.' { b',' } else { b'.' });
            }
            3 => thou = Some(s[last]),
            _ => return Err(ERR_AMOUNT),
        }
    }
    let has_sep = whole.iter().any(|&c| c == b'.' || c == b',');
    if let (Some(t), true) = (thou, has_sep) {
        let other = if t == b'.' { b',' } else { b'.' };
        if whole.contains(&other) { return Err(ERR_AMOUNT); }
        for (gi, g) in whole.split(|&c| c == t).enumerate() {
            let size_ok = if gi == 0 { (1..=3).contains(&g.len()) } else { g.len() == 3 };
            if !size_ok || !all_digits(g) { return Err(ERR_AMOUNT); }
        }
    } else if !all_digits(whole) {
        return Err(ERR_AMOUNT);
    }
    // Every character of `whole` is now a digit or a valid thousands separator.
    let digits = whole.iter().filter(|c| c.is_ascii_digit());
    if digits.clone().count() > 13 { return Err(ERR_AMOUNT); }
    let whole_value = digits.fold(0i64, |acc, &c| acc * 10 + i64::from(c - b'0'));
    let frac = match dec.len() { 1 => digits_value(dec) * 10, 2 => digits_value(dec), _ => 0 };
    let cents = whole_value * 100 + frac;
    Ok(if neg { -cents } else { cents })
}

/// Days since 1970-01-01 (Howard Hinnant's days_from_civil).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// `YYYY-MM-DD`, `DD/MM/YYYY` or `DD-MM-YYYY` to days since 1970-01-01. Err carries error code 3.
pub fn parse_date(raw: &[u8]) -> Result<i64, u32> {
    let s = trim_st(raw);
    if s.len() != 10 { return Err(ERR_DATE); }
    let (y, m, d) = if s[4] == b'-' && s[7] == b'-' && all_digits(&s[0..4]) && all_digits(&s[5..7]) && all_digits(&s[8..]) {
        (digits_value(&s[0..4]), digits_value(&s[5..7]), digits_value(&s[8..]))
    } else if (s[2] == b'/' || s[2] == b'-') && s[5] == s[2] && all_digits(&s[0..2]) && all_digits(&s[3..5]) && all_digits(&s[6..]) {
        (digits_value(&s[6..]), digits_value(&s[3..5]), digits_value(&s[0..2]))
    } else {
        return Err(ERR_DATE);
    };
    if !(1900..=2100).contains(&y) || !(1..=12).contains(&m) || d < 1 { return Err(ERR_DATE); }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let dim = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(m - 1) as usize];
    if d > dim { return Err(ERR_DATE); }
    Ok(days_from_civil(y, m, d))
}

/// ASCII letters upper-cased, everything outside A–Z / 0–9 removed.
/// Borrows when the reference is already normal (the usual case), so no copy is made.
pub fn norm_ref(raw: &[u8]) -> Cow<'_, [u8]> {
    if raw.iter().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()) {
        Cow::Borrowed(raw)
    } else {
        Cow::Owned(raw.iter().map(u8::to_ascii_uppercase).filter(u8::is_ascii_alphanumeric).collect())
    }
}

/// `norm_ref` of a field, keeping the borrow from the file text when there is one.
fn ref_key<'t>(field: &Cow<'t, [u8]>) -> Cow<'t, [u8]> {
    match field {
        Cow::Borrowed(b) => norm_ref(b),
        Cow::Owned(v) => Cow::Owned(norm_ref(v).into_owned()),
    }
}

const NONE: usize = usize::MAX;

/// Ledger rows grouped by a key, each group in file order. A group is a chain through `next`
/// (first and last row per key), so a million mostly-unique keys cost no per-key vector.
struct Groups<K> {
    ends: HashMap<K, (usize, usize)>,
    next: Vec<usize>,
}

impl<K: Hash + Eq> Groups<K> {
    fn with_capacity(n: usize) -> Self {
        Groups { ends: HashMap::with_capacity(n), next: Vec::with_capacity(n) }
    }

    fn push(&mut self, key: K, row: usize) {
        self.next.resize(row + 1, NONE);
        match self.ends.entry(key) {
            Entry::Occupied(mut e) => {
                let last = &mut e.get_mut().1;
                self.next[*last] = row;
                *last = row;
            }
            Entry::Vacant(e) => {
                e.insert((row, row));
            }
        }
    }

    /// Rows with this key, in file order.
    fn rows<'a, Q: Hash + Eq + ?Sized>(&'a self, key: &Q) -> impl Iterator<Item = usize> + 'a
    where
        K: Borrow<Q>,
    {
        let first = self.ends.get(key).map(|e| e.0);
        std::iter::successors(first, move |&i| Some(self.next[i]).filter(|&n| n != NONE))
    }
}

/// A required column: accepted header names, in order of preference.
type Want = [&'static [&'static str]; 3];

/// Reads one CSV table and calls `on_row(line_no, fields, cols)` for each data line.
/// Err is (line, code).
fn read_table<'t, F>(text: &'t [u8], want: &Want, mut on_row: F) -> Result<(), (u64, u32)>
where
    F: FnMut(u64, &[Cow<'t, [u8]>], &[usize; 3]) -> Result<(), u32>,
{
    let mut fields: Vec<Cow<'t, [u8]>> = Vec::new();
    let text = text.strip_prefix("\u{FEFF}".as_bytes()).unwrap_or(text);
    let mut line_no = 0u64;
    let mut sep = b',';
    let mut cols: Option<[usize; 3]> = None;
    for raw in text.split_inclusive(|&c| c == b'\n') {
        line_no += 1;
        let line = raw.strip_suffix(b"\n").unwrap_or(raw);
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.iter().all(|&c| is_st(c)) { continue; }
        match cols {
            None => {
                sep = if line.contains(&b';') && !line.contains(&b',') { b';' } else { b',' };
                let names: Vec<Vec<u8>> = split_fields(line, sep)
                    .map_err(|code| (line_no, code))?
                    .iter()
                    .map(|f| f.to_ascii_lowercase())
                    .collect();
                let mut found = [0usize; 3];
                for (k, alts) in want.iter().enumerate() {
                    let pos = alts.iter().find_map(|a| names.iter().position(|nm| nm.as_slice() == a.as_bytes()));
                    found[k] = pos.ok_or((line_no, ERR_HEADER))?;
                }
                cols = Some(found);
            }
            Some(ref c) => {
                split_fields_into(line, sep, &mut fields).map_err(|code| (line_no, code))?;
                if c.iter().any(|&ci| ci >= fields.len()) { return Err((line_no, ERR_COLUMNS)); }
                on_row(line_no, &fields, c).map_err(|code| (line_no, code))?;
            }
        }
    }
    if cols.is_none() { return Err((0, ERR_HEADER)); }
    Ok(())
}

/// Validates UTF-8 and drops the BOM the way JavaScript's `TextDecoder('utf-8', { fatal: true })` does.
fn decode(bytes: &[u8]) -> Result<&[u8], (u64, u32)> {
    std::str::from_utf8(bytes).map_err(|_| (0, ERR_UTF8))?;
    Ok(bytes.strip_prefix("\u{FEFF}".as_bytes()).unwrap_or(bytes))
}

const LEDGER_WANT: Want = [&["ref", "reference"], &["date"], &["amount"]];
const BANK_WANT: Want = [&["reference", "ref"], &["date"], &["amount"]];

/// Runs the reconciliation. `report(phase, done, matched, differs, by_amount_date, only_bank)`
/// is called every 50,000 data lines of each file.
pub fn reconcile(ledger: &[u8], bank: &[u8], report: &mut dyn FnMut(u32, u64, u64, u64, u64, u64)) -> Outcome {
    // Size the tables once from the line count instead of growing them row by row.
    let rows = ledger.iter().filter(|&&c| c == b'\n').count() + 1;
    let mut ld: Vec<i64> = Vec::with_capacity(rows);
    let mut lc: Vec<i64> = Vec::with_capacity(rows);
    let mut lline: Vec<u32> = Vec::with_capacity(rows);
    let mut used: Vec<bool> = Vec::with_capacity(rows);
    let mut by_ref: Groups<Cow<[u8]>> = Groups::with_capacity(rows);
    let mut by_amount: Groups<i64> = Groups::with_capacity(rows);

    let ledger_run = decode(ledger).and_then(|text| {
        read_table(text, &LEDGER_WANT, |line_no, f, cols| {
            let c = parse_amount(&f[cols[2]])?;
            let d = parse_date(&f[cols[1]])?;
            let r = ref_key(&f[cols[0]]);
            let i = ld.len();
            ld.push(d);
            lc.push(c);
            lline.push(line_no as u32);
            used.push(false);
            if !r.is_empty() { by_ref.push(r, i); }
            by_amount.push(c, i);
            if (i + 1) % 50000 == 0 { report(1, (i + 1) as u64, 0, 0, 0, 0); }
            Ok(())
        })
    });
    if let Err((line, code)) = ledger_run { return Outcome::Error { file: 1, line, code }; }

    let mut counts = [0u64; 5];
    let mut exceptions: Vec<[u32; 3]> = Vec::new();
    let mut seen = 0u64;
    let bank_run = decode(bank).and_then(|text| {
        read_table(text, &BANK_WANT, |line_no, f, cols| {
            let c = parse_amount(&f[cols[2]])?;
            let d = parse_date(&f[cols[1]])?;
            let r = ref_key(&f[cols[0]]);
            let line_no = line_no as u32;
            let mut done = false;
            if !r.is_empty() {
                let mut first_unused = None;
                let mut same = None;
                for i in by_ref.rows(r.as_ref()) {
                    if used[i] { continue; }
                    if first_unused.is_none() { first_unused = Some(i); }
                    if lc[i] == c { same = Some(i); break; }
                }
                if let Some(i) = same {
                    used[i] = true;
                    counts[0] += 1;
                    done = true;
                } else if let Some(i) = first_unused {
                    used[i] = true;
                    counts[1] += 1;
                    exceptions.push([1, line_no, lline[i]]);
                    done = true;
                }
            }
            if !done {
                let mut best = None;
                let mut best_gap = 4;
                for j in by_amount.rows(&c) {
                    if used[j] { continue; }
                    let g = (ld[j] - d).abs();
                    if g < best_gap {
                        best_gap = g;
                        best = Some(j);
                        if g == 0 { break; }
                    }
                }
                if let Some(j) = best {
                    used[j] = true;
                    counts[2] += 1;
                    exceptions.push([2, line_no, lline[j]]);
                } else {
                    counts[3] += 1;
                    exceptions.push([3, line_no, 0]);
                }
            }
            seen += 1;
            if seen % 50000 == 0 { report(2, seen, counts[0], counts[1], counts[2], counts[3]); }
            Ok(())
        })
    });
    if let Err((line, code)) = bank_run { return Outcome::Error { file: 2, line, code }; }

    for (i, &u) in used.iter().enumerate() {
        if !u {
            counts[4] += 1;
            exceptions.push([4, 0, lline[i]]);
        }
    }
    Outcome::Done { counts, exceptions }
}

// ---- WebAssembly interface (same shape as the Blood module, see SPEC.md) ----
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    fn progress(phase: u32, done: u64, matched: u64, differs: u64, by_amount_date: u64, only_bank: u64);
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn progress(_: u32, _: u64, _: u64, _: u64, _: u64, _: u64) {}

#[no_mangle]
pub extern "C" fn blood_alloc(n: usize, _align: usize) -> *mut u8 {
    let mut v: Vec<u8> = Vec::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// Writes the 80-byte header `[status, file, line, code, c0..c4, n]` (u64 LE) then n × `[kind, bank_line, ledger_line]` (u32 LE).
/// Returns 0 when written, 2 when `out` is too small.
///
/// # Safety
/// The pointers must be valid for their lengths (the page allocates them with `blood_alloc`).
#[no_mangle]
pub unsafe extern "C" fn reconcile_c(lp: *const u8, ll: usize, bp: *const u8, bl: usize, out: *mut u8, out_len: usize) -> i32 {
    let ledger = std::slice::from_raw_parts(lp, ll);
    let bank = std::slice::from_raw_parts(bp, bl);
    let outcome = reconcile(ledger, bank, &mut |ph, n, m, mm, fz, ob| progress(ph, n, m, mm, fz, ob));
    let (head, exceptions): ([u64; 10], &[[u32; 3]]) = match &outcome {
        Outcome::Error { file, line, code } => ([1, u64::from(*file), *line, u64::from(*code), 0, 0, 0, 0, 0, 0], &[]),
        Outcome::Done { counts, exceptions } => {
            let c = counts;
            ([0, 0, 0, 0, c[0], c[1], c[2], c[3], c[4], exceptions.len() as u64], exceptions)
        }
    };
    let need = 80 + 12 * exceptions.len();
    if out_len < need { return 2; }
    let o = std::slice::from_raw_parts_mut(out, need);
    for (k, v) in head.iter().enumerate() { o[k * 8..k * 8 + 8].copy_from_slice(&v.to_le_bytes()); }
    for (e, x) in exceptions.iter().enumerate() {
        for (k, v) in x.iter().enumerate() {
            let at = 80 + e * 12 + k * 4;
            o[at..at + 4].copy_from_slice(&v.to_le_bytes());
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn amt(s: &str) -> Result<i64, u32> { parse_amount(s.as_bytes()) }
    fn date(s: &str) -> Result<i64, u32> { parse_date(s.as_bytes()) }

    #[test]
    fn amounts() {
        assert_eq!(amt("1.234"), Ok(123400));
        assert_eq!(amt("1,234"), Ok(123400));
        assert_eq!(amt("1.234,56"), Ok(123456));
        assert_eq!(amt("1,234.56"), Ok(123456));
        assert_eq!(amt("-12.50"), Ok(-1250));
        assert_eq!(amt("+12.5"), Ok(1250));
        assert_eq!(amt(" 7 "), Ok(700));
        assert_eq!(amt("1.234.567"), Ok(123456700));
        assert_eq!(amt("9999999999999.99"), Ok(999999999999999));
    }

    #[test]
    fn amount_errors() {
        for bad in ["", "  ", "-", "+-1", "1.2345", "12,34.5", "1.234.56", "1,234.567.8", "12.34.5", ".5", "5.",
                    "1,23,456", "1234,567", "1.2a", "€5", "1,,234", "10000000000000", "1.234,567"] {
            assert_eq!(amt(bad), Err(ERR_AMOUNT), "{bad:?}");
        }
    }

    #[test]
    fn dates() {
        assert_eq!(date("1970-01-01"), Ok(0));
        assert_eq!(date("2024-02-29"), Ok(19782));
        assert_eq!(date("29/02/2024"), Ok(19782));
        assert_eq!(date("29-02-2024"), Ok(19782));
        assert_eq!(date("2000-02-29"), Ok(11016));
        for bad in ["2026-02-30", "2023-02-29", "1900-02-29", "2026-13-01", "2026-00-10", "2026-01-00",
                    "1899-12-31", "2101-01-01", "2026-1-01", "2026/01/01", "01/01-2026", "2026-01-0a", ""] {
            assert_eq!(date(bad), Err(ERR_DATE), "{bad:?}");
        }
    }

    #[test]
    fn references() {
        assert_eq!(norm_ref(b"inv-1001 ").as_ref(), b"INV1001");
        assert_eq!(norm_ref("é-x_9".as_bytes()).as_ref(), b"X9");
        assert!(matches!(norm_ref(b"INV1001"), Cow::Borrowed(_)));
        assert!(norm_ref(b" -/ ").is_empty());
    }

    #[test]
    fn fields() {
        let f = split_fields(br#" "a ""q"" ; b" , c ,"#, b',').unwrap();
        let v: Vec<&[u8]> = f.iter().map(|x| x.as_ref()).collect();
        assert_eq!(v, vec![&b"a \"q\" ; b"[..], b"c", b""]);
        assert_eq!(split_fields(b"\"abc", b','), Err(ERR_QUOTE));
        assert_eq!(split_fields(b"\"abc\" x,1", b','), Err(ERR_QUOTE));
    }

    #[test]
    fn small_run() {
        let l = b"\xEF\xBB\xBFref;date;amount\r\nA-1;2026-01-01;1.234,50\r\n\r\nB;02/01/2026;5\r\n";
        let b = b"txid,reference,date,amount\nT1,a1,2026-01-01,1234.50\nT2,,2026-01-04,5\n";
        let r = reconcile(l, b, &mut |_, _, _, _, _, _| {});
        assert_eq!(r.to_json(), r#"{"status":0,"counts":[1,0,1,0,0],"exceptions":[[2,3,4]]}"#);
        let r = reconcile(b"ref,date,amount\n", b"\xFF", &mut |_, _, _, _, _, _| {});
        assert_eq!(r.to_json(), r#"{"status":1,"file":2,"line":0,"code":5}"#);
    }
}
