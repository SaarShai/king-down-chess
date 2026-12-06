/**
 * Known finding burn-guard-capital: a Burn by a guard lands on the capital under guardCaptures any and guardNoCapital.
 * Engine defect at src/rules/engine.ts:1879, src/rules/engine.ts:898.
 * The test expects the violation of pending.guard-lands (a pending check of findings.ts, not yet a registry entry) on the clean engine.
 * It must flip when the engine is repaired: then emit the case again as clean-must-pass.
 * Emitted by tools/rules-matrix/emit-test.ts from tools/rules-matrix/findings.ts; do not edit by hand.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { PENDING_CHECKS } from '../findings';
import type { ShrunkCase } from '../shrink';
import { findLegal, scenarioStart } from '../types';

const CASE: Pick<ShrunkCase, 'invariant' | 'rules' | 'fen' | 'state' | 'move' | 'lan'> = {
  "invariant": "pending.guard-lands",
  "rules": {
    "hands": [
      [
        "Burn"
      ],
      []
    ],
    "guardCaptures": "any",
    "guardNoCapital": true
  },
  "fen": "4k3/8/8/8/3n4/8/1G6/4K3 w - - 0 1",
  "move": {
    "captures": [
      27
    ],
    "from": 9,
    "to": 27,
    "power": "burn"
  },
  "lan": "Gb2xd4!N"
};

describe("rules matrix regression known-burn-guard-capital", () => {
  it("burn-guard-capital still fails pending.guard-lands (flip when repaired)", async () => {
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
