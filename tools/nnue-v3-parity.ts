/**
 * The parity fixture of net v3 (docs/specs/nnue-v3/format.md section 8), in the `kdn2/1` format.
 *
 *   tsx tools/nnue-v3-parity.ts --out DIR/parity-v3-10k [--count 10000 --seed 20261207]
 *
 * It takes the records and the rule views of the v2 fixture (tools/nnue-v2-export.ts), embeds its v2
 * blob in a v3 blob with a random OC and OCB, and writes the v3 output of each record in bytes 136..139.
 * The meta file holds the v3 blob. It also writes two copies with a planted fault, which the trainer's
 * parity check must refuse: `-fault-oc` (one OC weight negated in the blob) and `-fault-card` (one more
 * card in one record).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WHITE, type Color } from '../src/rules/engine';
import { RULES, setRules, type Rules } from '../src/rules/rules';
import { HIDDEN } from '../src/ai/nnue/net';
import { N3_WEIGHTS, NF, O3_OC, O3_OCB, embedV2, loadNet3, net3Features, nnue3Eval, packNet3 } from '../src/ai/nnue/net-v3';
import { mulberry32 } from '../src/sim/rng';
import { R, blobInts, buildFixture, ctxOfRecord, metaText, outputsBytes, type Meta2 } from './nnue-v2-export';

const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');
/** The span of the random OC and OCB weights, as the trainer's real-data check uses. */
const OC_SPAN = 1500;

/** The v3 blob of a v2 blob with OC and OCB random in ±`OC_SPAN`. */
function randomOcBlob(v2b64: string, seed: number): string {
  const w = blobInts(embedV2(v2b64)), rng = mulberry32(seed ^ 0x3b3b3b3b);
  for (let i = O3_OC; i < N3_WEIGHTS; i++) w[i] = Math.round((rng() * 2 - 1) * OC_SPAN);
  return packNet3(w);
}

export interface Fixture3 { bin: Uint8Array; meta: Meta2; outputs: Int32Array; context: number; changed: number }

/** The v3 fixture: the v2 fixture of the same seed, the v3 output of each record, the v3 blob in the meta. */
export function buildFixture3(opts: { count: number; seed: number }): Fixture3 {
  const v2 = buildFixture(opts), rules = { ...RULES };
  const blob = randomOcBlob(v2.meta.blob!, opts.seed);
  const bin = v2.bin.slice(), outputs = new Int32Array(opts.count);
  let context = 0, changed = 0;
  try {
    loadNet3(blob, 'residual');
    v2.meta.views.forEach((view, v) => {
      setRules(view.rules as Partial<Rules>);
      for (let i = 0; i < opts.count; i++) {
        const rec = bin.subarray(i * 144, (i + 1) * 144);
        if (rec[R.view] !== v) continue;
        const ctx = ctxOfRecord(rec), out = nnue3Eval(rec.slice(0, 64), rec[R.turn] as Color, ctx);
        if (net3Features(ctx, WHITE).some(Boolean) || net3Features(ctx, 1).some(Boolean)) context++;
        if (out !== v2.outputs[i]) changed++;
        outputs[i] = out;
        new DataView(rec.buffer, rec.byteOffset + R.out, 4).setInt32(0, out, true);
      }
    });
  } finally { setRules(rules); }
  const meta: Meta2 = { ...v2.meta, blob, outputsSha256: sha256(outputsBytes(outputs)), seed: opts.seed, ocSpan: OC_SPAN };
  return { bin, meta, outputs, context, changed };
}

/** The OC weight that most records read: the context column live in most records, its largest weight. */
function busiestOc(f: Fixture3): number {
  const live = new Array<number>(2 * NF).fill(0);
  for (let i = 0; i < f.meta.count; i++) {
    const rec = f.bin.subarray(i * 144, (i + 1) * 144), ctx = ctxOfRecord(rec), m = rec[R.turn] as Color;
    [net3Features(ctx, m), net3Features(ctx, (m ^ 1) as Color)].forEach((x, rel) => x.forEach((v, k) => { if (v) live[rel * NF + k]++; }));
  }
  const col = live.indexOf(Math.max(...live)), w = blobInts(f.meta.blob!);
  let best = O3_OC + col * 2 * HIDDEN;
  for (let j = 0; j < 2 * HIDDEN; j++) if (Math.abs(w[O3_OC + col * 2 * HIDDEN + j]) > Math.abs(w[best])) best = O3_OC + col * 2 * HIDDEN + j;
  if (w[best] === 0 || best >= O3_OCB) throw new Error('fixture: no OC weight to negate');
  return best;
}

function writeSet(out: string, bin: Uint8Array, meta: Meta2): Record<string, string> {
  mkdirSync(dirname(resolvePath(out)), { recursive: true });
  const text = metaText(meta);
  writeFileSync(`${out}.bin`, bin);
  writeFileSync(`${out}.json`, text);
  return { [`${out}.bin`]: sha256(bin), [`${out}.json`]: sha256(text) };
}

function arg(argv: readonly string[], name: string, d?: string): string {
  const i = argv.indexOf(`--${name}`);
  const v = i >= 0 ? argv[i + 1] : d;
  if (v === undefined) throw new Error(`--${name} is required`);
  return v;
}

function main(argv: readonly string[]): void {
  const out = arg(argv, 'out'), count = Number(arg(argv, 'count', '10000')), seed = Number(arg(argv, 'seed', '20261207'));
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(seed)) throw new Error('--count and --seed must be whole numbers');
  const f = buildFixture3({ count, seed });
  const files = writeSet(out, f.bin, f.meta);
  // Fault 1: one OC weight negated in the blob; the outputs stay.
  const at = busiestOc(f), w = blobInts(f.meta.blob!), was = w[at];
  w[at] = -w[at];
  Object.assign(files, writeSet(`${out}-fault-oc`, f.bin, { ...f.meta, blob: packNet3(w) }));
  // Fault 2: one more copy of a card in the first record with a context; the outputs stay.
  const bin2 = f.bin.slice();
  let rec = 0;
  while (!Array.from(bin2.subarray(rec * 144 + R.cardsW, rec * 144 + R.cardsW + 21)).some(Boolean)) rec++;
  const card = bin2.subarray(rec * 144 + R.cardsW, rec * 144 + R.cardsW + 21).indexOf(0);
  bin2[rec * 144 + R.cardsW + card]++;
  Object.assign(files, writeSet(`${out}-fault-card`, bin2, f.meta));
  let min = Infinity, max = -Infinity;
  for (const o of f.outputs) { min = Math.min(min, o); max = Math.max(max, o); }
  console.log(JSON.stringify({
    out, count, seed, context: f.context, changedFromV2: f.changed, outputs: [min, max], outputsSha256: f.meta.outputsSha256,
    blobTextSha256: sha256(f.meta.blob!), faultOc: { integer: at, ocIndex: at - O3_OC, was, now: -was }, faultCard: { record: rec, card, side: 'white' }, files,
  }, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolvePath(process.argv[1])) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e); process.exitCode = 1; }
}
