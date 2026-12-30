// CLI contract for every engine: `<engine> ledger.csv bank.csv` -> stdout one JSON line (JSON.stringify shape), stderr "ms=<n>".
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { reconcileV2 } = createRequire(import.meta.url)('../docs/recon-core.js');
const t0 = performance.now();
const r = reconcileV2(readFileSync(process.argv[2]), readFileSync(process.argv[3]));
const ms = performance.now() - t0;
process.stdout.write(JSON.stringify(r) + '\n'); process.stderr.write(`ms=${Math.round(ms)}\n`);
