/**
 * Known finding cards-a-3: setRules admits a hand of 9 cards; the 9th played bit is not in positionKey.
 * Engine defect at src/rules/rules.ts:846, src/rules/position-key.ts:168, src/rules/engine.ts:337.
 * The test expects the violation of pending.key-card-bits (a pending check of findings.ts, not yet a registry entry) on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { PENDING_CHECKS } from '../findings';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "pending.key-card-bits",
  "rules": {
    "hands": [
      [
        "Freeze",
        "Freeze",
        "Freeze",
        "Freeze",
        "Freeze",
        "Freeze",
        "Freeze",
        "Freeze",
        "Haste"
      ],
      []
    ]
  },
  "fen": "4k3/8/8/8/8/8/8/R3K3 w - - 0 1",
  "move": {
    "captures": [],
    "from": 0,
    "to": 24,
    "power": "haste"
  },
  "lan": "Ra1-a4!H"
};

describe("rules matrix regression known-cards-a-3", () => {
  it("cards-a-3 still fails pending.key-card-bits (flip when repaired)", async () => {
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
