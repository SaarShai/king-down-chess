/**
 * Known finding B2-rageb: a RageB copy of a reserve guard drop places a guard and keeps it waiting.
 * Engine defect at src/rules/engine.ts:1288, src/rules/engine.ts:1817, src/ai/search.ts:583.
 * The test expects the violation of cons.guards on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "cons.guards",
  "rules": {
    "guardReserve": "rank1",
    "hands": [
      [
        "RageB"
      ],
      []
    ]
  },
  "fen": "4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0",
  "move": {
    "captures": [],
    "from": 1,
    "to": 1,
    "drop": 9,
    "power": "rageb"
  },
  "lan": "G@b1"
};

describe("rules matrix regression known-B2-rageb", () => {
  it("B2-rageb still fails cons.guards (flip when repaired)", async () => {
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
