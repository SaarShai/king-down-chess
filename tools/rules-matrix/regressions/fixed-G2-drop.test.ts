/**
 * Regression test fixed-G2-drop: it asserts that the engine of this checkout offers the move of this
 * 1-move case and that the check state.lan-unique holds on it. A move the engine no longer offers fails the test.
 * Repaired finding G2-drop: the repair of B2 removes the power-tagged guard drop, so G@a1 has one move.
 * It runs from tools/rules-matrix/regressions/ (it imports ../bundle).
 * Emitted by tools/rules-matrix/emit-test.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { NOT_APPLICABLE, findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "state.lan-unique",
  "rules": {
    "guardReserve": "rank1",
    "kings": [
      {
        "king": "Flame",
        "power": "Haste"
      },
      null
    ]
  },
  "fen": "4k3/p7/8/8/8/8/8/4K3 b - - 0 1 g1.0",
  "move": {
    "captures": [],
    "from": 48,
    "to": 40
  },
  "lan": "a7-a6"
};

describe("rules matrix regression fixed-G2-drop", () => {
  it("fixed-G2-drop passes state.lan-unique", async () => {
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
        const ply = { index: 0, before, move, after, legalBefore: legal };
        try { result = check!.check(api, ply, { patch: CASE.rules, legalAfter: api.legalMoves(after) }); } catch (e) { result = `throws: ${String(e)}`; }
      }
      expect(result === null || result === NOT_APPLICABLE ? null : result, `${CASE.invariant} holds`).toBeNull();
    } finally {
      api.setRules();
    }
  }, 30_000);
});
