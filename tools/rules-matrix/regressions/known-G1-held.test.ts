/**
 * Known finding G1-held: FEN drops Position.ply: after held turns the position reads back as Black at ply 1.
 * Engine defect at src/rules/setup.ts:214, src/rules/engine.ts:2256.
 * The test expects the violation of key.fen-legal on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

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

describe("rules matrix regression known-G1-held", () => {
  it("G1-held still fails key.fen-legal (flip when repaired)", async () => {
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
