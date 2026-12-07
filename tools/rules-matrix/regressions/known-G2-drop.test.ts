/**
 * Known finding G2-drop: a power-tagged guard drop prints the same LAN as the plain drop.
 * Engine defect at src/rules/setup.ts:245, src/rules/setup.ts:256.
 * The test expects the violation of state.lan-unique on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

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

describe("rules matrix regression known-G2-drop", () => {
  it("G2-drop still fails state.lan-unique (flip when repaired)", async () => {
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
