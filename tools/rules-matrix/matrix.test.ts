/**
 * The interaction matrix: a fresh emission (the pairwise run, then the build) equals the stored
 * digest; every covered pair has a witness that replays; every excluded pair names a rule; every
 * cell value comes from the sets that execution produces; each item's executed layers agree with
 * the scout map; the markdown view holds the three pair grids at their sizes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { STATUS_IDS } from './detect-status';
import { EXCLUSIONS } from './exclusions';
import { HOOKS, cards, pairUniverse, powers } from './factors';
import { STEPS } from './layers';
import {
  AXIS_STATUSES, CAUSE_CODE, HOOK_LABELS, POWER_LABELS, SCOUT_LAYERS, STATUS_KINDS, STATUS_LABELS, STATUS_STEPS,
  emitMatrix, matrixDigest, matrixMarkdown, type InteractionMatrix, type MatrixDigestFile, type PairCell,
} from './matrix';
import { replayWitnesses, type PairWitness } from './pairwise';
import type { Api } from './types';

const LONG = 120_000;
const DIGEST_FILE = resolve(W, 'tools/rules-matrix/interaction-matrix.digest.json');
const CODE = /^[1-4][<>+][1-4]$/;

type Covered = Extract<PairCell, { state: 'covered' }>;

describe('interaction matrix', () => {
  let api: Api;
  let m: InteractionMatrix;
  let witnesses: PairWitness[];
  let md: string;

  beforeAll(async () => {
    const loaded = await loadEngine(W);
    api = loaded.api;
    const r = await emitMatrix(api, loaded.identity, { checkout: W });
    m = r.matrix;
    witnesses = r.witnesses;
    md = matrixMarkdown(m);
  }, LONG);

  it('a fresh emission equals the stored digest', () => {
    const stored = JSON.parse(readFileSync(DIGEST_FILE, 'utf8')) as MatrixDigestFile;
    expect(matrixDigest(m)).toBe(m.sha256);
    expect(m.counts).toEqual(stored.counts);
    expect(m.sha256).toBe(stored.sha256);
  });

  it('holds every pair of the universe once, in universe order, as covered, excluded or uncovered', () => {
    const universe = pairUniverse(api);
    expect(m.pairs.map(c => c.pair)).toEqual(universe.map(p => p.id));
    const n = m.counts.pairs.all;
    expect(n.raw).toBe(1296);
    expect(n.covered + n.excluded + n.uncovered).toBe(n.raw);
    expect(m.pairs.filter(c => c.state === 'covered')).toHaveLength(n.covered);
  });

  it('gives every covered pair a witness that replays on a fresh bundle', async () => {
    const byPair = new Map(witnesses.map(w => [w.pair, w]));
    const covered = m.pairs.filter((c): c is Covered => c.state === 'covered');
    for (const c of covered) {
      const w = byPair.get(c.pair);
      expect(w, c.pair).toBeDefined();
      expect(w!.scenario.id).toBe(c.witness);
      expect(w!.kinds).toEqual(c.kinds);
    }
    const { api: fresh } = await loadEngine(W);
    const replay = replayWitnesses(fresh, covered.map(c => byPair.get(c.pair)!));
    expect(replay.witnesses).toBe(covered.length);
    expect(replay.mismatches).toEqual([]);
    expect(replay.violations.filter(v => !v.finding)).toEqual([]);
  }, LONG);

  it('names a rule of exclusions.ts for every excluded pair', () => {
    const rules = new Map(EXCLUSIONS.map(r => [r.id, r]));
    for (const c of m.pairs) {
      if (c.state !== 'excluded') continue;
      const rule = rules.get(c.rule);
      expect(rule, c.pair).toBeDefined();
      expect(c.cause).toBe(rule!.cause);
      expect(c.reason).toBe(rule!.reason);
      expect(rule!.evidence.length, c.rule).toBeGreaterThan(0);
    }
  });

  it('holds only cell values that execution produces', () => {
    const items = new Set(m.items.map(i => i.key));
    const runIds = new Set([...m.pairs.filter(c => c.state === 'covered').map(c => (c as Covered).witness)]);
    const fromRun = (where: string): boolean => {
      const run = where.replace(/#\d+$/, '');
      return /#\d+$/.test(where) && (runIds.has(run) || items.has(run.split('/')[0]));
    };
    for (const c of m.pairs) {
      expect(['covered', 'excluded', 'uncovered'], c.pair).toContain(c.state);
      if (c.state === 'uncovered') expect(c.reason.length, c.pair).toBeGreaterThan(0);
      if (c.state !== 'covered') continue;
      const [a, b] = c.pair.split('|');
      expect(c.met.code, c.pair).toMatch(CODE);
      expect(c.met.code[0] + c.met.code[2], c.pair).toBe(c.met.layerOf[0].slice(1) + c.met.layerOf[1].slice(1));
      expect(c.met.code[1], c.pair).toBe(c.met.actor === a ? '>' : c.met.actor === b ? '<' : '+');
      expect([null, a, b], c.pair).toContain(c.met.actor);
      for (const k of c.kinds) expect(['direct', 'intercept', 'intercepted'], c.pair).toContain(k);
      expect(c.met.reason.length, c.pair).toBeGreaterThan(0);
      expect(c.layers.every(l => /^L[1-4]$/.test(l)), c.pair).toBe(true);
    }
    for (const [key, row] of Object.entries(m.statusCells)) {
      expect(items.has(key), key).toBe(true);
      for (const [s, cell] of Object.entries(row)) {
        expect(AXIS_STATUSES, `${key} ${s}`).toContain(s);
        const kinds = Object.keys(cell);
        expect(kinds.length, `${key} ${s}`).toBeGreaterThan(0);
        for (const k of kinds) expect(STATUS_KINDS, `${key} ${s}`).toContain(k);
        for (const where of Object.values(cell)) expect(fromRun(where!), `${key} ${s} ${where}`).toBe(true);
      }
    }
    for (const t of m.triples.direct.list) expect(runIds.has(t.scenario), t.triple).toBe(true);
    expect(m.triples.universe).toBe(18 * 36 * 12);
    expect(m.triples.pairwiseCovered).toBeLessThanOrEqual(m.triples.valid);
  });

  it('agrees with the scout map on the layers of each item, by execution', () => {
    const keys = [...HOOKS.map(h => `hook:${h}`), ...powers(api).map(p => `power:${p}`), ...cards(api).map(c => `card:${c}`)];
    expect(Object.keys(SCOUT_LAYERS).sort()).toEqual([...keys].sort());
    for (const s of STATUS_IDS) expect(STATUS_STEPS[s], s).toBeDefined();
    const stepIds = new Set(STEPS.map(s => s.id));
    for (const ids of Object.values(STATUS_STEPS)) for (const id of ids) expect(stepIds.has(id), id).toBe(true);
    expect(m.items).toHaveLength(18 + 12 + 36 + AXIS_STATUSES.length);
    for (const i of m.items) {
      expect(i.contradictions, `${i.key}: executed ${Object.keys(i.executed).join(' ')}, stated ${i.stated.layers.join(' ')}`).toEqual([]);
      for (const l of Object.keys(i.executed)) expect(i.stated.layers, i.key).toContain(l);
    }
    // Execution finds each of the four layers somewhere.
    const at = (key: string) => m.items.find(i => i.key === key)!.executed;
    expect(at('hook:swap').L3).toBeDefined();
    expect(at('card:Freeze').L2).toBeDefined();
    expect(at('power:Leap').L1).toBeDefined();
    expect(at('hook:promotes').L4).toBeDefined();
  });

  it('has short labels for every hook, power and status, each one unique', () => {
    expect(Object.keys(HOOK_LABELS).sort()).toEqual([...HOOKS].sort());
    expect(Object.keys(POWER_LABELS).sort()).toEqual(powers(api).sort());
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...AXIS_STATUSES].sort());
    for (const labels of [HOOK_LABELS, POWER_LABELS, STATUS_LABELS]) expect(new Set(Object.values(labels)).size).toBe(Object.keys(labels).length);
  });

  it('shows the three pair grids in the markdown view with the right sizes', () => {
    const lines = md.split('\n');
    const grid = (title: RegExp): string[][] => {
      const at = lines.findIndex(l => title.test(l));
      expect(at, String(title)).toBeGreaterThanOrEqual(0);
      const rows: string[][] = [];
      for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i].split('|').slice(1, -1).map(x => x.trim()));
      return rows;
    };
    const cellText = new RegExp(`^(|[1-4][<>+][1-4]\\*?|${Object.values(CAUSE_CODE).join('|')})$`);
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
    // Each covered pair shows a code, each excluded pair its cause code, each uncovered pair a blank.
    const shown = [...hc1, ...hc2, ...hp, ...cp].flatMap(r => r.slice(1));
    const n = m.counts.pairs.all;
    expect(shown.filter(x => /^[1-4]/.test(x))).toHaveLength(n.covered);
    expect(shown.filter(x => x.startsWith('x'))).toHaveLength(n.excluded);
    expect(shown.filter(x => x === '')).toHaveLength(n.uncovered);
  });
});
