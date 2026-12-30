"""Reconciliation v2 in plain Python (see SPEC.md). CLI: recon2.py ledger.csv bank.csv -> one JSON line, stderr ms=."""
import json, re, sys, time

_NOT_REF = re.compile(r"[^A-Z0-9]")
_AMOUNT_CHARS = re.compile(r"[0-9.,]+")

class RecErr(Exception):
    def __init__(self, code, line=0):
        self.code, self.line = code, line

def trim(s): return s.strip(" \t")

def split_fields(line, sep):
    if '"' not in line:
        return [x.strip(" \t") for x in line.split(sep)]
    out, i, n = [], 0, len(line)
    while True:
        while i < n and line[i] in " \t": i += 1
        if i < n and line[i] == '"':
            v, i = [], i + 1
            while True:
                if i >= n: raise RecErr(4)
                c = line[i]
                if c == '"':
                    if i + 1 < n and line[i + 1] == '"': v.append('"'); i += 2; continue
                    i += 1; break
                v.append(c); i += 1
            while i < n and line[i] in " \t": i += 1
            if i < n and line[i] != sep: raise RecErr(4)
            out.append("".join(v))
        else:
            j = line.find(sep, i)
            if j < 0: j = n
            out.append(trim(line[i:j])); i = j
        if i >= n: break
        i += 1
        if i >= n: out.append(""); break
    return out

def all_digits(s): return s.isascii() and s.isdigit()

def parse_amount(raw):
    s = trim(raw)
    if not s: raise RecErr(2)
    neg = False
    if s[0] in "+-": neg = s[0] == "-"; s = s[1:]
    if not s or not ("0" <= s[0] <= "9") or not ("0" <= s[-1] <= "9"): raise RecErr(2)
    if not _AMOUNT_CHARS.fullmatch(s): raise RecErr(2)
    last = max(s.rfind("."), s.rfind(","))
    whole, dec, thou = s, "", None
    if last >= 0:
        k = len(s) - last - 1
        if k in (1, 2): dec, whole, thou = s[last + 1:], s[:last], ("," if s[last] == "." else ".")
        elif k == 3: thou = s[last]
        else: raise RecErr(2)
    digits = whole
    if thou is not None and ("." in whole or "," in whole):
        other = "," if thou == "." else "."
        if other in whole: raise RecErr(2)
        g = whole.split(thou)
        if not (1 <= len(g[0]) <= 3) or not all_digits(g[0]): raise RecErr(2)
        if any(len(x) != 3 or not all_digits(x) for x in g[1:]): raise RecErr(2)
        digits = "".join(g)
    if not all_digits(digits) or len(digits) > 13: raise RecErr(2)
    cents = int(digits) * 100 + (int(dec) * 10 if len(dec) == 1 else int(dec) if len(dec) == 2 else 0)
    return -cents if neg else cents

def days_from_civil(y, m, d):
    y -= 1 if m <= 2 else 0
    era = (y if y >= 0 else y - 399) // 400
    yoe = y - era * 400
    doy = (153 * (m - 3 if m > 2 else m + 9) + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468

def parse_date(raw):
    s = trim(raw)
    if len(s) == 10 and s[4] == "-" and s[7] == "-" and all_digits(s[:4]) and all_digits(s[5:7]) and all_digits(s[8:]):
        y, m, d = int(s[:4]), int(s[5:7]), int(s[8:])
    elif len(s) == 10 and s[2] in "/-" and s[5] == s[2] and all_digits(s[:2]) and all_digits(s[3:5]) and all_digits(s[6:]):
        d, m, y = int(s[:2]), int(s[3:5]), int(s[6:])
    else: raise RecErr(3)
    if y < 1900 or y > 2100 or m < 1 or m > 12 or d < 1: raise RecErr(3)
    leap = (y % 4 == 0 and y % 100 != 0) or y % 400 == 0
    if d > [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]: raise RecErr(3)
    return days_from_civil(y, m, d)

def norm_ref(raw):
    return _NOT_REF.sub("", raw.encode("ascii", "ignore").decode().upper())

def read_table(text, want, on_row):
    if text.startswith("\ufeff"): text = text[1:]
    cols, sep = None, ","
    for line_no, line in enumerate(text.split("\n"), 1):
        if line.endswith("\r"): line = line[:-1]
        if not line.strip(" \t"): continue
        if cols is None:
            sep = ";" if (";" in line and "," not in line) else ","
            try: names = [x.lower() for x in split_fields(line, sep)]
            except RecErr as e: e.line = line_no; raise
            cols = []
            for alts in want:
                idx = next((names.index(a) for a in alts if a in names), -2)
                cols.append(idx)
            if -2 in cols: raise RecErr(1, line_no)
            continue
        try:
            f = split_fields(line, sep)
            if any(c >= len(f) for c in cols): raise RecErr(6)
            on_row(line_no, f, cols)
        except RecErr as e:
            e.line = line_no; raise
    if cols is None: raise RecErr(1, 0)

def reconcile(lb, bb):
    file = 1
    try:
        try: lt = lb.decode("utf-8")
        except UnicodeDecodeError: raise RecErr(5, 0)
        ld, lc, lline, used, by_ref, by_amount = [], [], [], [], {}, {}
        def ledger_row(line_no, f, cols):
            c, d, r = parse_amount(f[cols[2]]), parse_date(f[cols[1]]), norm_ref(f[cols[0]])
            i = len(ld)
            ld.append(d); lc.append(c); lline.append(line_no); used.append(False)
            if r: by_ref.setdefault(r, []).append(i)
            by_amount.setdefault(c, []).append(i)
        read_table(lt, [["ref", "reference"], ["date"], ["amount"]], ledger_row)
        file = 2
        try: bt = bb.decode("utf-8")
        except UnicodeDecodeError: raise RecErr(5, 0)
        counts, exc = [0, 0, 0, 0, 0], []
        def bank_row(line_no, f, cols):
            c, d, r = parse_amount(f[cols[2]]), parse_date(f[cols[1]]), norm_ref(f[cols[0]])
            if r and r in by_ref:
                first, same = -1, -1
                for i in by_ref[r]:
                    if used[i]: continue
                    if first < 0: first = i
                    if lc[i] == c: same = i; break
                if same >= 0: used[same] = True; counts[0] += 1; return
                if first >= 0: used[first] = True; counts[1] += 1; exc.append([1, line_no, lline[first]]); return
            best, gap = -1, 4
            for j in by_amount.get(c, ()):
                if used[j]: continue
                g = abs(ld[j] - d)
                if g < gap:
                    gap, best = g, j
                    if g == 0: break
            if best >= 0: used[best] = True; counts[2] += 1; exc.append([2, line_no, lline[best]])
            else: counts[3] += 1; exc.append([3, line_no, 0])
        read_table(bt, [["reference", "ref"], ["date"], ["amount"]], bank_row)
        for i, u in enumerate(used):
            if not u: counts[4] += 1; exc.append([4, 0, lline[i]])
        return {"status": 0, "counts": counts, "exceptions": exc}
    except RecErr as e:
        return {"status": 1, "file": file, "line": e.line, "code": e.code}

if __name__ == "__main__":
    lb, bb = open(sys.argv[1], "rb").read(), open(sys.argv[2], "rb").read()
    t0 = time.perf_counter()
    r = reconcile(lb, bb)
    ms = (time.perf_counter() - t0) * 1000
    sys.stdout.write(json.dumps(r, separators=(",", ":")) + "\n")
    sys.stderr.write(f"ms={ms:.0f}\n")
