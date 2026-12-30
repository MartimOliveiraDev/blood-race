"""Synthetic bank statement + ledger for the reconciliation demo (fake data, fixed seed)."""
import random, sys, datetime as dt
N = int(sys.argv[1]) if len(sys.argv) > 1 else 1_000_000
out = sys.argv[2] if len(sys.argv) > 2 else "data"
rnd = random.Random(42)
base = dt.date(2026, 1, 1)
L = open(f"{out}/ledger.csv", "w"); B = open(f"{out}/bank.csv", "w")
L.write("ref,date,amount\n"); B.write("txid,date,amount,reference\n")
def amt(c): return f"{c//100}.{c%100:02d}" if c % 100 else (f"{c//100}" if rnd.random() < .3 else f"{c//100}.00")
tx = 0
for i in range(N):
    ref = f"INV{i:07d}"
    d = base + dt.timedelta(days=rnd.randrange(360))
    cents = rnd.randrange(100, 2_000_000)
    L.write(f"{ref},{d},{amt(cents)}\n")
    r = rnd.random()
    if r < 0.005:            # missing from bank
        continue
    bd, bc, bref = d, cents, ref
    if r < 0.025:            # amount mismatch
        bc = cents + rnd.choice([-1, 1]) * rnd.randrange(1, 500)
    elif r < 0.04:           # reference missing -> fuzzy match by amount+date
        bref = ""; bd = d + dt.timedelta(days=rnd.randrange(0, 3))
    elif r < 0.05:           # posted a few days later, ref intact
        bd = d + dt.timedelta(days=rnd.randrange(1, 4))
    tx += 1
    B.write(f"TX{tx:08d},{bd},{amt(bc)},{bref}\n")
    if rnd.random() < 0.005:  # extra bank line (fee) with no ledger entry
        tx += 1
        B.write(f"TX{tx:08d},{d},{amt(rnd.randrange(50, 3000))},FEE\n")
