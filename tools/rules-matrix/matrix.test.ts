/**
 * The interaction matrix. Default mode builds the matrix from the stored witnesses (no pair search)
 * and checks: the stored digest and its counts (evidence counts and contradictions included); every
 * pair of the universe once, as covered, excluded or uncovered; every cell value from execution or
 * from layers.ts; the stated layers from layers.ts only, each digit tagged; each contradiction with
 * its ply; the layer verdict (every contradiction and outside code digit on the accepted list); a wrong
 * stored witness digest makes its cell uncovered; a changed witness set builds without a throw; the
 * markdown grids at their sizes. The digest guards the matrix content; engine behaviour is guarded by
 * the witness replay, the cell digest check and the invariants on the stored plies.
 * With KINGDOWN_RULES_MATRIX_FULL=1 it also runs the fresh pair search, replays its witnesses on a
 * fresh bundle, and compares the fresh matrix with the stored build.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { AMENDED, FROZEN } from './exclusions';
import { HOOKS, cards, pairUniverse, powers } from './factors';
import { ITEM_STEPS, STATUS_STEPS, STEPS, itemLayers, statusLayers } from './layers';
import * as matrixModule from './matrix';
import {
  AXIS_STATUSES, CAUSE_CODE, HOOK_LABELS, POWER_LABELS, STATUS_KINDS, STATUS_LABELS,
  ACCEPTED_LAYER_EXCEPTIONS, buildMatrix, emitMatrix, layerVerdict, matrixDigest, matrixMarkdown, storedMatrixInput,
  type InteractionMatrix, type MatrixDigestFile, type MatrixInput, type PairCell,
} from './matrix';
import { replayWitnesses } from './pairwise';
import type { Api, EngineIdentity } from './types';

const LONG = 15_000;
const FULL = process.env.KINGDOWN_RULES_MATRIX_FULL === '1';
const DIGEST_FILE = resolve(W, 'tools/rules-matrix/interaction-matrix.digest.json');
const CODE = /^[1-4][<>+][1-4]$/;
const RUN_AT = /#\d+(: |$)/;

type Covered = Extract<PairCell, { state: 'covered' }>;

describe('interaction matrix, built from the stored witnesses', () => {
  let api: Api;
  let identity: EngineIdentity;
  let input: MatrixInput;
  let m: InteractionMatrix;
  let md: string;

  beforeAll(async () => {
    const loaded = await loadEngine(W);
    api = loaded.api;
    identity = loaded.identity;
    input = storedMatrixInput();
    m = buildMatrix(api, identity, input, W);
    md = matrixMarkdown(m);
  }, LONG);

  it('equals the stored digest, counts and evidence counts included', () => {
    const stored = JSON.parse(readFileSync(DIGEST_FILE, 'utf8')) as MatrixDigestFile;
    const regenerate = 'stale matrix digest? run: node_modules/.bin/tsx tools/rules-matrix/cli.ts matrix --update-digest';
    expect(matrixDigest(m)).toBe(m.sha256);
    expect(m.counts, regenerate).toEqual(stored.counts);
    expect(m.sha256, regenerate).toBe(stored.sha256);
  });

  it('holds every pair of the universe once, in universe order, as covered, excluded or uncovered', () => {
    const universe = pairUniverse(api);
    expect(m.pairs.map(c => c.pair)).toEqual(universe.map(p => p.id));
    const n = m.counts.pairs.all;
    expect(n.raw).toBe(1296);
    expect(n.covered + n.excluded + n.uncovered).toBe(n.raw);
    expect(m.pairs.filter(c => c.state === 'covered')).toHaveLength(n.covered);
    // Every stored witness is accounted for: covered here, now excluded, or no longer holding.
    expect(m.input.stored).toBe(input.witnesses.length);
    expect(m.input.used + m.input.nowExcluded.length + m.input.failed.length).toBe(m.input.stored);
  });

  it('takes each covered cell from a stored witness with the same scenario and kinds', () => {
    const byPair = new Map(input.witnesses.map(w => [w.pair, w]));
    for (const c of m.pairs.filter((x): x is Covered => x.state === 'covered')) {
      const w = byPair.get(c.pair);
      expect(w, c.pair).toBeDefined();
      expect(w!.scenario.id).toBe(c.witness);
      expect(w!.kinds).toEqual(c.kinds);
      expect(c.evidence).toBe('executed');
    }
    for (const f of m.input.failed) expect(m.pairs.find(c => c.pair === f.pair)?.state, f.pair).not.toBe('covered');
  });

  it('names a frozen or amended rule, its list and its label for every excluded pair', () => {
    const frozen = new Map(FROZEN.map(r => [r.id, r]));
    const amended = new Map(AMENDED.map(r => [r.id, r]));
    for (const c of m.pairs) {
      if (c.state !== 'excluded') continue;
      expect(c.evidence).toBe('anchored');
      if (c.list === 'frozen') {
        const rule = frozen.get(c.rule);
        expect(rule, c.pair).toBeDefined();
        expect(c.cause).toBe(rule!.cause);
        expect(c.label).toBe(rule!.cause);
        expect(c.reason).toBe(rule!.reason);
        expect(rule!.evidence.length, c.rule).toBeGreaterThan(0);
      } else {
        const rule = amended.get(c.rule);
        expect(rule, c.pair).toBeDefined();
        expect(c.label).toBe(rule!.label);
      }
    }
  });

  it('holds only cell values that execution or layers.ts gives', () => {
    const items = new Set(m.items.map(i => i.key));
    const runIds = new Set(m.pairs.filter((c): c is Covered => c.state === 'covered').map(c => c.witness));
    const fromRun = (where: string): boolean => {
      const run = where.replace(/#\d+$/, '');
      return /#\d+$/.test(where) && (runIds.has(run) || items.has(run.split('/')[0]));
    };
    for (const c of m.pairs) {
      if (c.state === 'uncovered') { expect(c.reason.length, c.pair).toBeGreaterThan(0); continue; }
      if (c.state !== 'covered') continue;
      const [a, b] = c.pair.split('|');
      expect(c.met.code, c.pair).toMatch(CODE);
      expect(c.met.code[0] + c.met.code[2], c.pair).toBe(c.met.layerOf[0].slice(1) + c.met.layerOf[1].slice(1));
      expect(c.met.code[1], c.pair).toBe(c.met.actor === a ? '>' : c.met.actor === b ? '<' : '+');
      expect([null, a, b], c.pair).toContain(c.met.actor);
      for (const k of c.kinds) expect(['direct', 'intercept', 'intercepted'], c.pair).toContain(k);
      // An anchored code digit is a stated layer of that item (layers.ts).
      c.met.layerEvidence.forEach((e, k) => { if (e === 'anchored') expect(itemLayers(k ? b : a), c.pair).toContain(c.met.layerOf[k]); });
      // `layers`: the observed layers of the two digits; `statedLayers`: the union of the items' stated layers.
      expect([...new Set(c.met.layerOf)].sort(), c.pair).toEqual(c.layers);
      expect([...new Set([...itemLayers(a), ...itemLayers(b)])].sort(), c.pair).toEqual(c.statedLayers);
    }
    for (const [key, row] of Object.entries(m.statusCells)) {
      expect(items.has(key), key).toBe(true);
      for (const [s, cell] of Object.entries(row)) {
        expect(AXIS_STATUSES, `${key} ${s}`).toContain(s);
        const kinds = Object.keys(cell);
        expect(kinds.length, `${key} ${s}`).toBeGreaterThan(0);
        for (const k of kinds) expect(STATUS_KINDS, `${key} ${s}`).toContain(k);
        for (const v of Object.values(cell)) {
          if (v!.evidence === 'executed') { expect(fromRun(v!.at), `${key} ${s} ${v!.at}`).toBe(true); continue; }
          const id = v!.at.replace(/^layers\.ts /, '');
          expect(ITEM_STEPS[key], `${key} ${s} ${v!.at}`).toContain(id);
          expect(STATUS_STEPS[s], `${key} ${s} ${v!.at}`).toContain(id);
        }
      }
    }
    for (const t of m.triples.direct.list) expect(runIds.has(t.scenario), t.triple).toBe(true);
    expect(m.triples.universe).toBe(18 * 36 * 12);
    expect(m.triples.pairwiseCovered).toBeLessThanOrEqual(m.triples.valid);
  });

  it('counts the evidence of each axis from the cells', () => {
    const e = m.counts.evidence;
    const n = m.counts.pairs.all;
    expect(e.pairCells).toEqual({ executed: n.covered, anchored: n.excluded, none: n.uncovered });
    expect(e.pairCodeDigits.executed + e.pairCodeDigits.anchored).toBe(2 * n.covered);
    let ex = 0, an = 0;
    for (const row of Object.values(m.statusCells)) for (const cell of Object.values(row)) for (const v of Object.values(cell)) v!.evidence === 'executed' ? ex++ : an++;
    expect(e.statusCells).toEqual({ executed: ex, anchored: an });
    const digits = m.items.flatMap(i => Object.values(i.digits));
    expect(e.layerDigits.all.executed).toBe(digits.filter(d => d!.evidence === 'executed').length);
    expect(e.layerDigits.all.anchored).toBe(digits.filter(d => d!.evidence === 'anchored').length);
    expect(e.layerDigits.all.contradicted).toBe(m.contradictions.length);
  });

  it('reads the stated layers from layers.ts only, and tags each layer digit', () => {
    // No second layer table in matrix.ts (SPEC 12 note 5).
    expect('SCOUT_LAYERS' in matrixModule).toBe(false);
    expect('STATUS_STEPS' in matrixModule).toBe(false);
    const keys = [...HOOKS.map(h => `hook:${h}`), ...powers(api).map(p => `power:${p}`), ...cards(api).map(c => `card:${c}`)];
    expect(Object.keys(ITEM_STEPS).sort()).toEqual([...keys].sort());
    const stepIds = new Set(STEPS.map(s => s.id));
    for (const ids of Object.values(STATUS_STEPS)) for (const id of ids) expect(stepIds.has(id), id).toBe(true);
    expect(m.items).toHaveLength(18 + 12 + 36 + AXIS_STATUSES.length);
    for (const i of m.items) {
      expect(i.stated, i.key).toEqual(i.factor === 'status' ? statusLayers(i.id) : itemLayers(i.key));
      expect(Object.keys(i.digits).sort(), i.key).toEqual(i.stated);
      for (const l of i.stated) {
        const d = i.digits[l]!;
        expect(d.evidence, `${i.key} ${l}`).toBe(i.executed[l] ? 'executed' : 'anchored');
        if (d.evidence === 'executed') expect(d.at, `${i.key} ${l}`).toMatch(RUN_AT);
      }
      // Every executed layer is a digit or a contradiction with the ply that shows it.
      for (const l of Object.keys(i.executed)) {
        if (i.stated.includes(l as never)) continue;
        const c = i.contradictions.find(x => x.layer === l);
        expect(c, `${i.key} ${l}`).toBeDefined();
        expect(c!.at, `${i.key} ${l}`).toMatch(RUN_AT);
      }
    }
    expect(m.contradictions).toHaveLength(m.items.reduce((n, i) => n + i.contradictions.length, 0));
    // A pair-code digit outside the stated layers is listed with its witness ply.
    for (const x of m.pairContradictions) {
      expect(itemLayers(x.item), x.pair).not.toContain(x.layer);
      expect(x.at, x.pair).toMatch(/#\d+$/);
    }
    expect(m.unplaced).toHaveLength(m.counts.items.unplaced);
    // Execution finds each of the four layers somewhere.
    const at = (key: string) => m.items.find(i => i.key === key)!.digits;
    expect(at('hook:swap').L3?.evidence).toBe('executed');
    expect(at('card:Freeze').L2?.evidence).toBe('executed');
    expect(at('power:Leap').L1?.evidence).toBe('executed');
    expect(at('hook:promotes').L4?.evidence).toBe('executed');
  });

  it('passes the layer verdict: every contradiction and every outside code digit is on the accepted list', () => {
    const v = layerVerdict(m);
    expect(v.open, 'add a reasoned entry to ACCEPTED_LAYER_EXCEPTIONS (matrix.ts) with its section of OUT/layer-decisions.md, or repair the cause').toEqual([]);
    expect(v.accepted).toHaveLength(m.contradictions.length + m.pairContradictions.length);
    for (const e of ACCEPTED_LAYER_EXCEPTIONS) {
      expect(e.reason.length, `${e.item} ${e.layer}`).toBeGreaterThan(20);
      expect(e.see, `${e.item} ${e.layer}`).toMatch(/layer-decisions\.md section \d/);
    }
  });

  it('makes a cell uncovered when a stored witness digest differs (a live rule change on a witness ply)', () => {
    const victim = input.witnesses.find(w => m.pairs.find(c => c.pair === w.pair)?.state === 'covered')!;
    for (const [field, reason] of [['legalBefore', 'the legal set before the witness ply'], ['after', 'a result position']] as const) {
      const broken = { ...victim, digests: { ...victim.digests, [field]: '0'.repeat(64) } };
      const x = buildMatrix(api, identity, { ...input, witnesses: input.witnesses.map(w => (w === victim ? broken : w)) }, W);
      expect(x.pairs.find(c => c.pair === victim.pair)?.state, field).toBe('uncovered');
      expect(x.input.failed.find(f => f.pair === victim.pair)?.reason, field).toContain(reason);
    }
  }, LONG);

  it('builds without a throw when the witness set changes', () => {
    const half = input.witnesses.filter((_, k) => k % 2 === 0);
    const victim = input.witnesses.find((w, k) => k % 2 === 1 && m.pairs.find(c => c.pair === w.pair)?.state === 'covered')!;
    const broken = { ...victim, scenario: { ...victim.scenario, moves: [{ from: 0, to: 63, captures: [] }] } };
    const changed: MatrixInput = { ...input, witnesses: [...half, broken], uncovered: input.uncovered.slice(0, 5) };
    const x = buildMatrix(api, identity, changed, W);
    expect(x.counts.pairs.all.raw).toBe(1296);
    expect(x.input.failed.some(f => f.pair === broken.pair)).toBe(true);
    expect(x.pairs.find(c => c.pair === broken.pair)?.state).toBe('uncovered');
    expect(x.counts.pairs.all.covered).toBeLessThan(m.counts.pairs.all.covered);
    expect(x.sha256).not.toBe(m.sha256);
  }, LONG);

  it('has short labels for every hook, power and status, each one unique', () => {
    expect(Object.keys(HOOK_LABELS).sort()).toEqual([...HOOKS].sort());
    expect(Object.keys(POWER_LABELS).sort()).toEqual(powers(api).sort());
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...AXIS_STATUSES].sort());
    for (const labels of [HOOK_LABELS, POWER_LABELS, STATUS_LABELS]) expect(new Set(Object.values(labels)).size).toBe(Object.keys(labels).length);
  });

  it('shows the three pair grids in the markdown view with the right sizes and marks anchored digits', () => {
    const lines = md.split('\n');
    const grid = (title: RegExp): string[][] => {
      const at = lines.findIndex(l => title.test(l));
      expect(at, String(title)).toBeGreaterThanOrEqual(0);
      const rows: string[][] = [];
      for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i].split('|').slice(1, -1).map(x => x.trim()));
      return rows;
    };
    const cellText = new RegExp(`^(|[1-4]'?[<>+][1-4]'?\\*?|${Object.values(CAUSE_CODE).join('|')})$`);
    const check = (rows: string[][], nRows: number, nCols: number) => {
      expect(rows[0]).toHaveLength(nCols + 1);
      expect(rows.length - 2).toBe(nRows);
      for (const r of rows.slice(2)) for (const x of r.slice(1)) expect(x, r[0]).toMatch(cellText);
      return rows.slice(2);
    };
    const head = (title: RegExp) => grid(title)[0].slice(1);
    expect([...head(/^### H x C, part 1/), ...head(/^### H x C, part 2/)]).toEqual(HOOKS.map(h => HOOK_LABELS[h]));
    expect(head(/^### H x P/)).toEqual(powers(api).map(p => POWER_LABELS[p]));
    const hc1 = check(grid(/^### H x C, part 1/), 36, 9), hc2 = check(grid(/^### H x C, part 2/), 36, 9);
    expect(hc1.map(r => r[0])).toEqual(cards(api));
    expect(hc2.map(r => r[0])).toEqual(cards(api));
    const hp = check(grid(/^### H x P/), 18, 12), cp = check(grid(/^### C x P/), 36, 12);
    expect(hp.map(r => r[0])).toEqual([...HOOKS]);
    expect(cp.map(r => r[0])).toEqual(cards(api));
    const shown = [...hc1, ...hc2, ...hp, ...cp].flatMap(r => r.slice(1));
    const n = m.counts.pairs.all;
    expect(shown.filter(x => /^[1-4]/.test(x))).toHaveLength(n.covered);
    expect(shown.filter(x => x.startsWith('x'))).toHaveLength(n.excluded);
    expect(shown.filter(x => x === '')).toHaveLength(n.uncovered);
    expect(shown.join('').split("'").length - 1).toBe(m.counts.evidence.pairCodeDigits.anchored);
  });
});

describe.runIf(FULL)('interaction matrix, full mode: the fresh pair search', () => {
  it('replays every fresh witness on a fresh bundle and equals the stored build', async () => {
    const { api, identity } = await loadEngine(W);
    const { matrix, witnesses } = await emitMatrix(api, identity, { checkout: W });
    const covered = matrix.pairs.filter((c): c is Covered => c.state === 'covered');
    const byPair = new Map(witnesses.map(w => [w.pair, w]));
    const { api: fresh } = await loadEngine(W);
    const replay = replayWitnesses(fresh, covered.map(c => byPair.get(c.pair)!));
    expect(replay.witnesses).toBe(covered.length);
    expect(replay.mismatches).toEqual([]);
    expect(replay.violations.filter(v => !v.finding)).toEqual([]);
    const stored = buildMatrix(api, identity, storedMatrixInput(), W);
    expect(matrix.counts).toEqual(stored.counts);
    expect(matrix.sha256).toBe(stored.sha256);
  }, 600_000);
});
