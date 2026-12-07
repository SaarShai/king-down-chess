/**
 * Known finding cards-a-4-march: a March card beside an always-on March king duplicates a plain pawn double step.
 * Engine defect at src/rules/engine.ts:1732, src/rules/engine.ts:384.
 * The test expects the violation of pending.no-twin-move (a pending check of findings.ts, not yet a registry entry) on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { PENDING_CHECKS } from '../findings';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "pending.no-twin-move",
  "rules": {
    "hands": [
      [
        "March"
      ],
      []
    ],
    "kings": [
      {
        "king": "Mud",
        "power": "March"
      },
      null
    ],
    "marchUses": 0
  },
  "fen": "4k3/8/8/8/8/P7/8/4K3 w - - 0 1",
  "move": {
    "captures": [],
    "from": 16,
    "to": 32,
    "power": "march"
  },
  "lan": "a3-a5!M"
};

describe("rules matrix regression known-cards-a-4-march", () => {
  it("cards-a-4-march still fails pending.no-twin-move (flip when repaired)", async () => {
    const { api } = await loadEngine();
    const check = PENDING_CHECKS.find(x => x.id === CASE.invariant);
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
