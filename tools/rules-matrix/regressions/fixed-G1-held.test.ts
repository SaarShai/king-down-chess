/**
 * Regression test fixed-G1-held: it asserts that the engine of this checkout offers the move of this
 * 1-move case and that the check key.fen-legal holds on it. A move the engine no longer offers fails the test.
 * A check that does not apply (NOT_APPLICABLE) fails the test too.
 * The legal list after the move must hold the witness moves Re8-e2 (no tag) 1 time, Re8-e1 (no tag) 0 times.
 * Repaired finding G1-held: after a held White turn, Black to move at full move 1 has both opening moves still to come,
 * in play and after the FEN round trip, so its first move may not give check (Re8-e1).
 * It runs from tools/rules-matrix/regressions/ (it imports ../bundle).
 * Emitted by tools/rules-matrix/emit-test.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { NOT_APPLICABLE, findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "key.fen-legal",
  "rules": {
    "secondPlayerDoubleFirstTurn": true
  },
  "fen": "4r2k/8/8/8/8/8/2O5/7K w - - 0 1 hc2",
  "state": {
    "ply": 3
  },
  "move": {
    "captures": [],
    "from": 10,
    "to": 10,
    "pass": true
  },
  "lan": "--"
};

const APPLIES: readonly { lan: string; power: string | null; count: number }[] = [
  {
    "lan": "Re8-e2",
    "power": null,
    "count": 1
  },
  {
    "lan": "Re8-e1",
    "power": null,
    "count": 0
  }
];

describe("rules matrix regression fixed-G1-held", () => {
  it("fixed-G1-held passes key.fen-legal", async () => {
    const { api } = await loadEngine();
    const check = invariantById(CASE.invariant);
    expect(check).toBeDefined();
    try {
      api.setRules(JSON.parse(JSON.stringify(CASE.rules)));
      const before = scenarioStart(api, CASE);
      const legal = api.legalMoves(before);
      const move = findLegal(legal, CASE.move);
      expect(move, `move ${CASE.lan} is legal`).toBeDefined();
      let result: unknown = null;
      if (move) {
        const after = api.makeMove(before, move);
        const legalAfter = api.legalMoves(after);
        for (const w of APPLIES) expect(legalAfter.filter(x => api.toLan(after, x) === w.lan && (x.power ?? null) === w.power).length, `witness ${w.lan} (${w.power ?? 'no tag'}) after ${CASE.lan}`).toBe(w.count);
        const ply = { index: 0, before, move, after, legalBefore: legal };
        try { result = check!.check(api, ply, { patch: CASE.rules, legalAfter: api.legalMoves(after) }); } catch (e) { result = `throws: ${String(e)}`; }
      }
      expect(result, `${CASE.invariant} applies`).not.toBe(NOT_APPLICABLE);
      expect(result, `${CASE.invariant} holds`).toBeNull();
    } finally {
      api.setRules();
    }
  }, 30_000);
});
