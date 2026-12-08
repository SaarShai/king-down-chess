/**
 * The status witness gate (SPEC 12 note 7): the stored file is small, every stored witness replays on
 * the clean engine with no mismatch and no FAIL, the digest formulas are the pair witness formulas, and
 * the composer gives the same witnesses twice.
 */
import { readFileSync, statSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { AXIS_STATUSES } from './matrix';
import { readWitnesses } from './witness-store';
import {
  STATUS_WITNESSES_FILE, aftersDigest, cellId, composeStatusWitnesses, legalDigest, readStatusWitnesses, replayStatusWitnesses,
  type StatusWitness,
} from './status-witness';
import type { PairWitness as PairWitnessLike } from './pairwise';
import { findLegal, scenarioStart, type Api, type Position } from './types';

/** The command that rebuilds status-witnesses.json after an engine change. */
const REGENERATE = 'stale status-witnesses.json: run node_modules/.bin/tsx tools/rules-matrix/status-witness.ts';

let api: Api;
let liveDigest: string;
let stored: StatusWitness[];
beforeAll(async () => {
  const c = await loadEngine();
  api = c.api;
  liveDigest = c.identity.sourceDigest;
  stored = readStatusWitnesses();
}, 30_000);

describe('status witnesses: the stored file', () => {
  it('was built from the live engine source, and stores the source digest only', () => {
    const engine = (JSON.parse(readFileSync(STATUS_WITNESSES_FILE, 'utf8')) as { engine: Record<string, unknown> }).engine;
    expect(Object.keys(engine)).toEqual(['sourceDigest']);
    expect(engine.sourceDigest, REGENERATE).toBe(liveDigest);
  });

  it('stays under 300 kB and holds witnesses of known statuses only', () => {
    expect(statSync(STATUS_WITNESSES_FILE).size).toBeLessThan(300_000);
    expect(stored.length).toBeGreaterThan(500);
    for (const w of stored) {
      expect(AXIS_STATUSES as readonly string[], w.cell).toContain(w.status);
      expect(w.cell).toBe(cellId(w.status, w.item));
    }
    // Carrier witnesses where the item's own move acts on the carrier: 13 of the 21 statuses, as composed.
    const own = new Set(stored.filter(w => w.carrier === 2).map(w => w.status));
    expect(own.size).toBeGreaterThanOrEqual(13);
  });

  it('replays every stored witness on the clean engine: no mismatch, no FAIL', () => {
    const r = replayStatusWitnesses(api, stored);
    expect(r.witnesses).toBe(stored.length);
    expect(r.mismatches, REGENERATE).toEqual([]);
    expect(r.violations.filter(v => !v.finding).map(v => `${v.pair} ${v.invariant}`)).toEqual([]);
  }, 60_000);
});

describe('status witnesses: the digest formulas', () => {
  it('gives the stored digests of pair witnesses (the same formulas as pairwise.ts)', () => {
    const pairs: PairWitnessLike[] = readWitnesses();
    let checked = 0;
    for (const w of pairs.slice(0, 60)) {
      try {
        api.setRules(JSON.parse(JSON.stringify(w.scenario.rules)));
        let pos: Position = scenarioStart(api, w.scenario);
        const afters: Position[] = [];
        let before = '', ok = true;
        for (const [i, mj] of w.scenario.moves.entries()) {
          const legal = api.legalMoves(pos), m = findLegal(legal, mj);
          if (!m) { ok = false; break; }
          if (i === w.plyIndex) before = legalDigest(legal);
          pos = api.makeMove(pos, m);
          afters.push(pos);
        }
        expect(ok, `${w.pair} plays`).toBe(true);
        expect(before, w.pair).toBe(w.digests.legalBefore);
        expect(aftersDigest(afters), w.pair).toBe(w.digests.after);
        checked++;
      } finally {
        api.setRules();
      }
    }
    expect(checked).toBe(Math.min(60, pairs.length));
  }, 30_000);
});

describe('status witnesses: the composer', () => {
  it('gives the same witnesses twice for one status and one item, and they replay clean', () => {
    const options = { onlyStatus: ['enPassant', 'frozen'], onlyItems: ['power:Darkness', 'card:Freeze'] };
    const a = composeStatusWitnesses(api, [], options), b = composeStatusWitnesses(api, [], options);
    const key = (w: StatusWitness) => JSON.stringify([w.cell, w.scenario, w.carrier, w.via, w.digests]);
    expect(a.witnesses.length).toBeGreaterThan(0);
    expect(a.witnesses.map(key)).toEqual(b.witnesses.map(key));
    expect(a.cells).toBe(4);
    const r = replayStatusWitnesses(api, a.witnesses);
    expect(r.mismatches).toEqual([]);
    // The stored file covers the cells this subset covers.
    const cells = new Set(stored.map(w => w.cell));
    for (const w of a.witnesses) expect(cells.has(w.cell), w.cell).toBe(true);
  }, 60_000);
});
