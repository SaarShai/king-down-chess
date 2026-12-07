/**
 * Regression test fixed-transcript-leap-hand: it asserts that the engine of this checkout offers the move of this
 * 1-move case and that the check game.transcript holds on it. A move the engine no longer offers fails the test.
 * A check that does not apply (NOT_APPLICABLE) fails the test too.
 * Repaired finding transcript-leap-hand: setOf built its base rules through setRules, which refused a hand beside a Leap king.
 * The repair: setOf merges the base rules without the checks of setRules (src/rules/transcript.ts).
 * It runs from tools/rules-matrix/regressions/ (it imports ../bundle).
 * Emitted by tools/rules-matrix/emit-test.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { NOT_APPLICABLE, findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "game.transcript",
  "rules": {
    "hands": [
      [
        "Haste"
      ],
      []
    ],
    "kings": [
      {
        "king": "Mud",
        "power": "Leap"
      },
      null
    ],
    "leapUses": 0
  },
  "fen": "4k3/8/8/8/8/8/8/R3K3 w - - 0 1",
  "move": {
    "captures": [],
    "from": 0,
    "to": 16,
    "power": "haste"
  },
  "lan": "Ra1-a3!H"
};

describe("rules matrix regression fixed-transcript-leap-hand", () => {
  it("fixed-transcript-leap-hand passes game.transcript", async () => {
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
      expect(result, `${CASE.invariant} applies`).not.toBe(NOT_APPLICABLE);
      expect(result, `${CASE.invariant} holds`).toBeNull();
    } finally {
      api.setRules();
    }
  }, 30_000);
});
