# Reconciliation spec (v2): every engine must behave exactly like this

Scope: a simplified 1-to-1 reconciliation used as a language benchmark. Not handled on purpose:
split payments (1-to-many), tolerances, multi-currency, CAMT.053 / MT940.

## Files
- Ledger columns (by header name, any order, extra columns ignored): `ref` (or `reference`), `date`, `amount`.
- Bank columns: `reference` (or `ref`), `date`, `amount`; `txid` optional.
- Header names: trimmed, case-insensitive.
- Bytes must be valid UTF-8, else error `5` (line 0). A leading UTF-8 BOM is ignored.
- Lines end with `\n`; a trailing `\r` is removed (CRLF files work).
- Line numbers are physical, 1-based, counting the header and blank lines.
- The first non-blank line is the header. Blank lines (empty or only spaces/tabs) are skipped everywhere.
- Separator: `;` if the header contains `;` and no `,`; otherwise `,`.
- Fields: trimmed of spaces and tabs. A field may be quoted: `"..."`, with `""` meaning one `"`.
  After a closing quote only spaces/tabs may come before the separator or end of line. An unclosed
  quote, or text after a closing quote, is error `4`. Quoted fields cannot span lines.
- Missing required header column: error `1` (line = header line).
- A data line with fewer fields than the highest required column index needs: error `6`.

## Amounts (to integer cents, no floating point)
1. Trim. Empty: error `2`.
2. Optional single leading `+` or `-`.
3. Remaining characters: digits, `.` and `,` only; must start and end with a digit. Else error `2`.
4. No separator: all digits are the whole part.
5. Else let `last` be the last separator and `k` the number of digits after it.
   - `k` = 1 or 2: `last` is the decimal point. Separators before it must all be the *other* character
     (thousands separators), else error `2`.
   - `k` = 3: there is no decimal part; every separator is a thousands separator and they must all be
     the same character, else error `2`. (So `1.234` and `1,234` both mean 1234.00.)
   - any other `k`: error `2`.
6. Thousands grouping, when separators are present in the whole part: first group 1–3 digits, every
   later group exactly 3 digits, else error `2`.
7. Whole part at most 13 digits, else error `2`.
8. cents = whole × 100 + decimals (one decimal digit d means d × 10). Apply the sign.

## Dates (to days since 1970-01-01)
Accepted: `YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY` (exact widths, digits only). Year 1900–2100,
month 1–12, day valid for the month (leap years: divisible by 4 and not by 100, or by 400).
Anything else: error `3`.

## References
Normalised: ASCII letters upper-cased, everything that is not `A–Z` or `0–9` removed
(`inv-1001 ` → `INV1001`). Empty after normalising = no reference. Ledger refs may repeat.

## Matching (bank lines in file order)
1. If the bank line has a reference with unused ledger lines carrying the same reference:
   pick the first such unused ledger line (file order) with the **same amount** → `matched` (kind 0);
   if none has the same amount, take the first unused one → `amount differs` (kind 1).
2. Otherwise: among unused ledger lines with the **same amount** and a date within **±3 days**,
   pick the one with the smallest day gap (ties: first in file order) → `matched by amount and date`
   (kind 2).
3. Otherwise → `only in bank` (kind 3).
After all bank lines: every unused ledger line → `only in ledger` (kind 4), in ledger file order.

## Output
- On error: `status = 1`, `file` (1 = ledger, 2 = bank), `line`, `code`. Processing stops at the first
  error; ledger is fully read before bank.
- On success: `status = 0`, counts `[matched, differs, by_amount_date, only_bank, only_ledger]` and the
  exception list: one `[kind, bank_line, ledger_line]` per kind 1–4 result (0 when there is no line),
  kinds 1–3 in bank order as they happen, then kind 4 in ledger order.
- Progress: report `(1, ledger_lines_done, 0,0,0,0)` every 50,000 ledger data lines and
  `(2, bank_lines_done, matched, differs, by_amount_date, only_bank)` every 50,000 bank data lines.

## WebAssembly interface (Blood and Rust)
`reconcile(ledger_ptr, ledger_len, bank_ptr, bank_len, out_ptr, out_len) -> i32` writes
little-endian u64 `[status, file, line, code, c0, c1, c2, c3, c4, n_exceptions]` (80 bytes) then
`n_exceptions` × three u32 `[kind, bank_line, ledger_line]`. Returns 0 if written, 2 if `out` is too
small. The page sizes `out` as 80 + 12 × (ledger lines + bank lines).
