/**
 * Known finding B1: secondPlayerDoubleFirstTurn gives White the extra move after a held first turn.
 * Engine defect at src/rules/engine.ts:1237, src/rules/engine.ts:2256.
 * The test expects the violation of term.hold on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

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

describe("rules matrix regression known-B1", () => {
  it("B1 still fails term.hold (flip when repaired)", async () => {
    const { api } = await loadEngine();
    const check = invariantById(CASE.invariant);
    expect(check).toBeDefined();
    try {
      api.setRules(JSON.parse(JSON.stringify(CASE.rules)));
      const before = scenarioStart(api, CASE);
      const legal = api.legalMoves(before);
      const move = findLegal(legal, CASE.move);
      let result: unknown = null;
      if (move) {
        const after = api.makeMove(before, move);
        const ply = { index: 0, before, move, after, legalBefore: legal };
        try { result = check!.check(api, ply, { patch: CASE.rules, legalAfter: api.legalMoves(after) }); } catch (e) { result = `throws: ${String(e)}`; }
      }
      expect(move, `move ${CASE.lan} is legal`).toBeDefined();
      expect(typeof result, `${CASE.invariant} fails`).toBe('string');
    } finally {
      api.setRules();
    }
  }, 30_000);
});
