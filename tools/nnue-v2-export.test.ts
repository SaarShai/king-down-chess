/**
 * The `kdn2/1` exporter (tools/nnue-v2-export.ts): the parity fixture agrees with the independent
 * reader and with the net, it is deterministic, it covers what the Python side must handle, and the
 * receipt pins its digests. The contract is docs/specs/nnue-v2/format.md.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { Game } from '../src/game';
import { RULES, setRules, type Rules } from '../src/rules/rules';
import { randomBackRank } from '../src/rules/setup';
import { mulberry32 } from '../src/sim/rng';
import { QA } from '../src/ai/nnue/net';
import { setEvalParams, shippedEvalParams } from '../src/ai/eval';
import { NET2_B64 } from '../src/ai/nnue/weights-v2';
import { FAIR_BAND_CARDS, dealArmy, randomKing, rulesFor } from '../src/interface/play/new-game';
import { resetSearchState, setPowerHold } from '../src/ai/search';
import { loadNet2, loadedNet2B64, net2Kind, net2View, nnue2Eval, nnue2EvalPos } from '../src/ai/nnue/net-v2';
import {
  FLAG, PRESET_NAMES, R, RECORD_BYTES, blobInts, buildData, buildFixture, ctxOfRecord, fixtureDigests, gamePlan, metaText, positionRecord, presetGame, productGame,
  referenceOutput, referenceViews, type DataOpts, type Fixture, type Meta2, type Preset,
} from './nnue-v2-export';

const SEED = 20261204, COUNT = 10000;
const recAt = (bin: Uint8Array, i: number): Uint8Array => bin.subarray(i * RECORD_BYTES, (i + 1) * RECORD_BYTES);

// Leave nothing behind after each test: the rules, the evaluation, the search tables and the power holds as at the start.
afterEach(() => { setRules(); setEvalParams(); resetSearchState(); setPowerHold(); });

/** Run `fn`, then put back the live rules and the loaded v2 net. */
function keep<T>(fn: () => T): T {
  const rules = { ...RULES }, b64 = loadedNet2B64(), kind = net2Kind();
  try { return fn(); } finally {
    setRules(rules);
    if (b64 !== null && b64 !== loadedNet2B64()) loadNet2(b64, kind);
  }
}

let big: Fixture | undefined;
const bigFixture = (): Fixture => (big ??= buildFixture({ count: COUNT, seed: SEED }));

/** Every record against the reader and against a fresh net call under its view's rules. */
function mismatches(f: Fixture): { reader: number; net: number } {
  const w = blobInts(f.meta.blob!);
  let reader = 0, net = 0;
  keep(() => {
    loadNet2(f.meta.blob!, 'residual');
    f.meta.views.forEach((v, vi) => {
      setRules(v.rules);
      for (let i = 0; i < f.meta.count; i++) {
        const rec = recAt(f.bin, i);
        if (rec[R.view] !== vi) continue;
        const stored = new DataView(rec.buffer, rec.byteOffset + R.out, 4).getInt32(0, true);
        if (referenceOutput(rec, f.meta, w) !== stored) reader++;
        if (nnue2Eval(rec.slice(0, 64), rec[R.turn] as 0 | 1, ctxOfRecord(rec)) !== stored) net++;
      }
    });
  });
  return { reader, net };
}

describe('nnue v2 export', () => {
  it('writes the format, and each stored output equals the independent reader and the net', () => {
    const f = buildFixture({ count: 600, seed: 7 });
    expect(f.bin.length).toBe(600 * 144);
    expect(f.meta.format).toBe('kdn2/1');
    expect(f.meta.recordBytes).toBe(144);
    expect(f.meta.views.length).toBeGreaterThanOrEqual(12);
    expect(mismatches(f)).toEqual({ reader: 0, net: 0 });
  }, 30_000);

  it('is deterministic: the same seed gives the same bytes, another seed does not', () => {
    const a = buildFixture({ count: 600, seed: 7 }), b = buildFixture({ count: 600, seed: 7 }), c = buildFixture({ count: 600, seed: 8 });
    expect(Buffer.from(a.bin).equals(Buffer.from(b.bin))).toBe(true);
    expect(JSON.stringify(a.meta)).toBe(JSON.stringify(b.meta));
    expect(Buffer.from(a.bin).equals(Buffer.from(c.bin))).toBe(false);
    expect(a.meta.blob).not.toBe(c.meta.blob);
  }, 30_000);

  it('covers each view, the lab types, the type rows off, every role, card copies, charges, both clamp edges and both signs', () => {
    const f = bigFixture(), w = blobInts(f.meta.blob!);
    const c = {
      views: f.meta.views.map(() => 0), types: { 12: 0, 13: 0, 14: 0, 15: 0 } as Record<number, number>, typeRowOff: 0,
      roles: [0, 0, 0, 0, 0, 0], cardCopies2: 0, charges: { 0: 0, 1: 0, 2: 0, 3: 0, more: 0 } as Record<string, number>,
      hidden: { low: 0, high: 0, inside: 0 }, positive: 0, negative: 0,
    };
    for (let i = 0; i < f.meta.count; i++) {
      const rec = recAt(f.bin, i), view = f.meta.views[rec[R.view]];
      c.views[rec[R.view]]++;
      const seen = new Set<number>();
      for (let s = 0; s < 64; s++) if (rec[s] & 15) seen.add(rec[s] & 15);
      for (const t of [12, 13, 14, 15]) if (seen.has(t)) c.types[t]++;
      if ([...seen].some(t => t <= 12 && !view.typed[t])) c.typeRowOff++;
      for (let r = 0; r < 6; r++) if ([...seen].some(t => view.roles[t] & (1 << r))) c.roles[r]++;
      let copies = false;
      for (let k = 0; k < 42; k++) if (rec[R.cardsW + k] >= 2) copies = true;
      if (copies) c.cardCopies2++;
      for (const q of [rec[R.chargesW], rec[R.chargesB]]) c.charges[q > 3 ? 'more' : q]++;
      for (const acc of referenceViews(rec, f.meta, w)) for (const x of acc) {
        if (x < 0) c.hidden.low++; else if (x > QA) c.hidden.high++; else c.hidden.inside++;
      }
      if (f.outputs[i] > 0) c.positive++; else if (f.outputs[i] < 0) c.negative++;
    }
    console.log('[nnue-v2-export] coverage', JSON.stringify({ ...c, viewNames: f.meta.views.map(v => v.name) }));
    for (const n of c.views) expect(n).toBeGreaterThan(0);
    for (const n of Object.values(c.types)) expect(n).toBeGreaterThan(0);
    expect(c.typeRowOff).toBeGreaterThan(0);
    for (const n of c.roles) expect(n).toBeGreaterThan(0);
    expect(c.cardCopies2).toBeGreaterThan(0);
    for (const n of Object.values(c.charges)) expect(n).toBeGreaterThan(0);
    for (const n of Object.values(c.hidden)) expect(n).toBeGreaterThan(0);
    expect(c.positive).toBeGreaterThan(0);
    expect(c.negative).toBeGreaterThan(0);
  }, 60_000);

  it('matches the parity receipt, and the receipt names the PyTorch backend', () => {
    const receipt = JSON.parse(readFileSync(new URL('./nnue-v2-parity-receipt.json', import.meta.url), 'utf8')) as Record<string, unknown>;
    const f = bigFixture(), d = fixtureDigests(f);
    expect(f.meta.count).toBe(COUNT);
    expect(mismatches(f)).toEqual({ reader: 0, net: 0 });
    expect(receipt.count).toBe(COUNT);
    expect(receipt.mismatches).toBe(0);
    expect(receipt.outputsSha256).toBe(d.outputsSha256);
    expect(receipt.outputsSha256).toBe(f.meta.outputsSha256);
    expect(receipt.fixtureSha256).toBe(d.fixtureSha256);
    expect(receipt.blobTextSha256).toBe(d.blobTextSha256);
    // The backend is copied by hand from the PyTorch parity run's own receipt; this test cannot run it.
    expect(receipt.backend).toBe('torch');
  }, 60_000);

  it('rounds the output as docs/specs/nnue-v2/format.md says: half up', () => {
    const meta: Meta2 = {
      format: 'kdn2/1', recordBytes: 144, count: 1, hidden: 32, qa: QA, qb: 4096, scale: 400, residualMax: 150, cards: [], powers: [], roles: [],
      homeSignatures: Array(16).fill(0),
      views: [{ roles: Array(16).fill(0), typed: Array(16).fill(false), signatures: Array(16).fill(0), flags: 0, rules: {} }],
    };
    const w = new Int16Array(52985);
    w.set([0x4b32, 2, 32, 21, 3, 6, 3, 8]);
    const outB = 24 + 1560 * 32 + 32 + 64, rec = new Uint8Array(144);
    w[outB] = 128;
    expect(referenceOutput(rec, meta, w)).toBe(13);
    w[outB] = -128;
    expect(referenceOutput(rec, meta, w)).toBe(-12);
    // One step below a half: -12.5 + 1 / 2^22 rounds up, -12.5 - 1 / 2^22 down.
    w[outB] = -129;
    expect(referenceOutput(rec, meta, w)).toBe(-13);
  });

  it('writes real positions that the reader and the net agree on, and plays a tiny data run', () => {
    const f = buildFixture({ count: 60, seed: 3 }), w = blobInts(f.meta.blob!);
    keep(() => {
      loadNet2(f.meta.blob!, 'residual');
      const rng = mulberry32(5);
      let checked = 0;
      for (const preset of PRESET_NAMES) for (let g = 0; g < 3; g++) {
        const { rules, pool } = presetGame(preset, rng);
        setRules(rules);
        const game = new Game(randomBackRank(rng, pool), RULES);
        for (let ply = 0; ply < 24 && game.status === 'playing'; ply++) {
          const pos = game.pos, v = net2View();
          const meta: Meta2 = { ...f.meta, views: [{ ...v, rules: rules as Partial<Rules> }] };
          const rec = positionRecord(pos, { score: 0, depth: 1, full: false, val: g === 0, view: 0, game: g });
          expect(!!(rec[R.flags] & FLAG.val)).toBe(g === 0);
          expect([preset, g, ply, referenceOutput(rec, meta, w)]).toEqual([preset, g, ply, nnue2EvalPos(pos)]);
          checked++;
          const legal = game.legal;
          game.play(legal[Math.floor(rng() * legal.length)]);
        }
      }
      expect(checked).toBeGreaterThan(100);
    });
    const presets: Preset[] = ['powers-cards', 'lab'];
    const d = buildData({ games: 2, seed: 11, presets, fullNodes: 6000, fastNodes: 2000, fullShare: 0.5, maxPlies: 14, openingPlies: 2, gameBase: 19 });
    expect(d.bin.length).toBe(d.meta.count * RECORD_BYTES);
    expect(d.meta.count).toBeGreaterThan(0);
    const games = new Set<number>();
    for (let i = 0; i < d.meta.count; i++) {
      const rec = recAt(d.bin, i), game = new DataView(rec.buffer, rec.byteOffset + R.game, 4).getUint32(0, true);
      games.add(game);
      expect(rec[R.view]).toBeLessThan(d.meta.views.length);
      expect(new DataView(rec.buffer, rec.byteOffset + R.out, 4).getInt32(0, true)).toBe(0);
      expect(!!(rec[R.flags] & FLAG.val)).toBe(gamePlan(game, presets).val);
    }
    expect([...games].every(g => g === 19 || g === 20)).toBe(true);
  }, 120_000);

  it('picks the validation games by blocks of the preset cycle, so they hold every preset', () => {
    const five = PRESET_NAMES.slice(0, 5) as Preset[], count: Record<string, number> = {};
    for (let n = 0; n < 100; n++) { const p = gamePlan(n, five); if (p.val) count[p.preset] = (count[p.preset] ?? 0) + 1; }
    expect(count).toEqual(Object.fromEntries(five.map(p => [p, 2])));
    const three: Preset[] = ['pieces', 'cards', 'lab'];
    expect(Array.from({ length: 12 }, (_, n) => n).filter(n => gamePlan(n, three).val)).toEqual([0, 1, 2]);
  });

  it('writes the same data bytes and the same meta text for the same options', () => {
    const o: DataOpts = { games: 2, seed: 4, presets: ['pieces', 'cards'], fullNodes: 3000, fastNodes: 1500, fullShare: 0.5, maxPlies: 10, openingPlies: 2 };
    const a = buildData(o), b = buildData(o);
    expect(a.meta.count).toBeGreaterThan(0);
    expect(Buffer.from(a.bin).equals(Buffer.from(b.bin))).toBe(true);
    expect(metaText(a.meta)).toBe(metaText(b.meta));
  }, 120_000);

  // The digests come from the code before the teacher, deal and card-take flags, with these options.
  const BASE: DataOpts = { games: 5, seed: 31, presets: ['pieces', 'powers', 'cards', 'powers-cards', 'lab'], fullNodes: 2000, fastNodes: 1000, fullShare: 0.5, maxPlies: 10, openingPlies: 2, gameBase: 3 };
  const sha = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

  it('writes the same bytes as before the new flags when no new flag is set', () => {
    const d = buildData(BASE);
    expect(d.meta.count).toBe(32);
    expect(sha(d.bin)).toBe('24d298df700971b67e5e069a94bcadd4bf2baf9b99e7e02eb70091a98f1fd09d');
    // The meta holds the rules of each preset: since KD-2026-12-25-ICE-WALL it names iceWallUses (the data bytes did not change); since KD-2026-12-27-NEAR it no longer names deathTouchReach, in three presets (the data bytes did not change).
    expect(sha(metaText(d.meta))).toBe('00f2b84ba8c49c61405eee4c7107ae336464e5548fe31a2b42722b5b8fd352c5');
  }, 120_000);

  it('--teacher-net: the teacher search runs the residual evaluator with the v2 blob, and the meta records it', () => {
    const o: DataOpts = { ...BASE, games: 2, presets: ['powers-cards'], teacherNet: 'shipped-v2' };
    const d = buildData(o, undefined, NET2_B64), base = buildData({ ...o, teacherNet: undefined });
    expect(d.meta.teacher).toEqual({ net: 'shipped-v2', evaluator: 'residual', netVersion: 2, sha256: sha(NET2_B64) });
    expect((d.meta.options as DataOpts).teacherNet).toBe('shipped-v2');
    expect(Buffer.from(d.bin).equals(Buffer.from(base.bin))).toBe(false);
    // A v1 blob, or a v2 blob with other type signatures, stops the run.
    expect(() => buildData(o, undefined, shippedEvalParams().net!.b64)).toThrow(/not a net v2 blob/);
    const w = blobInts(NET2_B64), packed = Buffer.alloc(w.length * 2);
    w[8 + 7] ^= 1;
    w.forEach((v, i) => packed.writeInt16LE(v, 2 * i));
    expect(() => buildData(o, undefined, packed.toString('base64'))).toThrow(/default type signatures/);
    expect(() => buildData(o)).toThrow(/go together/);
  }, 120_000);

  it('--deal product: deals as the Play page, and plays the product rules', () => {
    for (const preset of ['cards', 'powers-cards', 'powers'] as Preset[]) for (let s = 1; s <= 40; s++) {
      const g = productGame(preset, mulberry32(s))!, rng = mulberry32(s);
      const setup = g.mode;
      // rulesFor sets the player's King from the options; the other King and the hand come from the same draws.
      const rules = rulesFor(setup, rng, { cardPool: FAIR_BAND_CARDS, king: g.rules.kings![0] }, 0);
      expect([preset, s, g.rules, g.back]).toEqual([preset, s, rules, dealArmy(undefined, rng)]);
      if (setup !== 'cards') expect(randomKing(setup, mulberry32(s))).toEqual(g.rules.kings![0]);
    }
    expect(productGame('pieces', mulberry32(1))).toBeNull();
    expect(productGame('lab', mulberry32(1))).toBeNull();
    const o: DataOpts = { ...BASE, presets: ['cards', 'powers-cards', 'powers'], games: 3, deal: 'product' };
    const d = buildData(o);
    expect((d.meta.options as DataOpts).deal).toBe('product');
    let hands = 0;
    for (let i = 0; i < d.meta.count; i++) {
      const rec = recAt(d.bin, i);
      for (const off of [R.cardsW, R.cardsB]) for (let k = 0; k < 21; k++) if (rec[off + k]) {
        hands++;
        expect(FAIR_BAND_CARDS).toContain(d.meta.cards[k]);
      }
    }
    expect(hands).toBeGreaterThan(0);
    // The presets with no hand and no King do not change.
    const plain: DataOpts = { ...BASE, presets: ['pieces', 'lab'], games: 2 };
    expect(Buffer.from(buildData({ ...plain, deal: 'product' }).bin).equals(Buffer.from(buildData(plain).bin))).toBe(true);
  }, 120_000);

  it('--card-takes: passes the switch to the search, and the meta records it', () => {
    const o: DataOpts = { ...BASE, presets: ['cards', 'powers-cards'], games: 2, maxPlies: 16 };
    const off = buildData({ ...o, cardTakes: false }), on = buildData({ ...o, cardTakes: true }), none = buildData(o);
    expect((on.meta.options as DataOpts).cardTakes).toBe(true);
    expect((off.meta.options as DataOpts).cardTakes).toBe(false);
    expect(Buffer.from(off.bin).equals(Buffer.from(none.bin))).toBe(true);
    expect(Buffer.from(on.bin).equals(Buffer.from(off.bin))).toBe(false);
  }, 120_000);
});
