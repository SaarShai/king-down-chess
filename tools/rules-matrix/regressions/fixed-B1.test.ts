/**
 * Regression test fixed-B1: it asserts that the engine of this checkout offers the move of this
 * 1-move case and that the check term.hold holds on it. A move the engine no longer offers fails the test.
 * A check that does not apply (NOT_APPLICABLE) fails the test too.
 * The legal list after the move must hold the witness moves Ke8-d8 (no tag) 1 time, Nd5-e7 (no tag) 0 times.
 * Repaired finding B1: the turn holds on the first of Black's two opening moves (Black to move at full move 1,
 * no Position.doubled), not on ply 1. So a held White turn no longer takes Black's extra move.
 * It runs from tools/rules-matrix/regressions/ (it imports ../bundle).
 * Emitted by tools/rules-matrix/emit-test.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { NOT_APPLICABLE, findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "term.hold",
  "rules": {
    "secondPlayerDoubleFirstTurn": true,
    "kings": [
      {
        "king": "Flame",
        "power": "Haste"
      },
      null
    ]
  },
  "fen": "4k3/8/8/8/8/2N5/8/4K3 w - - 0 1",
  "state": {
    "ply": 1
  },
  "move": {
    "captures": [],
    "from": 18,
    "to": 35
  },
  "lan": "Nc3-d5"
};

const APPLIES: readonly { lan: string; power: string | null; count: number }[] = [
  {
    "lan": "Ke8-d8",
    "power": null,
    "count": 1
  },
  {
    "lan": "Nd5-e7",
    "power": null,
    "count": 0
  }
];

describe("rules matrix regression fixed-B1", () => {
  it("fixed-B1 passes term.hold", async () => {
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
