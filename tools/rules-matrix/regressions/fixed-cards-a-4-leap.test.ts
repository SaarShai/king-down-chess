/**
 * Repaired finding cards-a-4-leap: a Leap card beside an always-on Leap king duplicated a plain leap
 * (the twin Ra1-a3!L spent the card for the position of the plain Ra1-a3).
 * The repair: genPowerMovesRaw offers no Leap card move when the side's king has the always-on Leap
 * (src/rules/engine.ts, case 'Leap'); the plain leap of the slider stays. The Vault card is not changed.
 * Each case states its precondition: the Leap card is held and unplayed, and the side's king has Leap with
 * leapUses 0 (or, in a control case, no king power, so the card branch still runs). The case is lab only.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { PENDING_CHECKS } from '../findings';
import { NOT_APPLICABLE, findLegal, type Api, type Move, type MoveJson, type Position, type Rules } from '../types';

const MUD = { king: 'Mud', power: 'Leap' } as const;
const rulesOf = (hands: string[][], kings: (typeof MUD | null)[]): Partial<Rules> =>
  ({ hands, kings, leapUses: 0 }) as unknown as Partial<Rules>;
const sq = (name: string): number => (name.charCodeAt(1) - 49) * 8 + name.charCodeAt(0) - 97;
const plain = (from: string, to: string, extra: Partial<MoveJson> = {}): MoveJson => ({ captures: [], from: sq(from), to: sq(to), ...extra });
const leapMoves = (legal: readonly Move[]): Move[] => legal.filter(m => m.power === 'leap');
const FEN = '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1';

/** Set the rules, read the position, and return its legal moves. */
function setUp(api: Api, rules: Partial<Rules>, fen: string): { before: Position; legal: Move[] } {
  api.setRules(JSON.parse(JSON.stringify(rules)));
  const before = api.fromFen(fen);
  return { before, legal: api.legalMoves(before) };
}

/** The applied precondition: side `c` holds an unplayed Leap card, and its king has the always-on Leap (or none). */
function expectHeldLeap(api: Api, before: Position, c: 0 | 1, king: 'Leap' | null): void {
  expect(api.RULES.hands[c], `side ${c} holds the Leap card`).toContain('Leap');
  expect(before.used?.[c] ?? 0, `side ${c} has played no card`).toBe(0);
  if (king === 'Leap') {
    expect(api.RULES.kings[c]?.power, `side ${c} king has Leap`).toBe('Leap');
    expect(api.RULES.leapUses, 'Leap is always on').toBe(0);
  } else expect(api.RULES.kings[c], `side ${c} has no king power`).toBeNull();
}

describe('rules matrix regression fixed-cards-a-4-leap', () => {
  it('A: beside an always-on Leap king the card gives no move; the plain Ra1-a3 stays legal', async () => {
    const { api } = await loadEngine();
    try {
      const { before, legal } = setUp(api, rulesOf([['Leap'], []], [MUD, null]), FEN);
      expectHeldLeap(api, before, 0, 'Leap');
      expect(findLegal(legal, plain('a1', 'a3')), 'plain Ra1-a3 is legal').toBeDefined();
      expect(findLegal(legal, plain('a1', 'a3', { power: 'leap' })), 'Ra1-a3!L is not legal').toBeUndefined();
      expect(leapMoves(legal).map(m => api.toLan(before, m)), 'moves tagged leap').toEqual([]);
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('B (control): with no king power the same card still gives Ra1-a3!L and no plain Ra1-a3', async () => {
    const { api } = await loadEngine();
    try {
      const { before, legal } = setUp(api, rulesOf([['Leap'], []], [null, null]), FEN);
      expectHeldLeap(api, before, 0, null);
      expect(findLegal(legal, plain('a1', 'a3', { power: 'leap' })), 'Ra1-a3!L is legal').toBeDefined();
      expect(findLegal(legal, plain('a1', 'a3')), 'plain Ra1-a3 is not legal over the pawn').toBeUndefined();
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('C: a capture over an own pawn is plain only beside the Leap king, and tagged in the control', async () => {
    const { api } = await loadEngine();
    const fen = '4k3/8/8/n7/8/8/P7/R3K3 w - - 0 1';
    try {
      const { before, legal } = setUp(api, rulesOf([['Leap'], []], [MUD, null]), fen);
      expectHeldLeap(api, before, 0, 'Leap');
      expect(findLegal(legal, plain('a1', 'a5', { captures: [sq('a5')] })), 'plain Ra1xa5 is legal').toBeDefined();
      expect(leapMoves(legal).map(m => api.toLan(before, m)), 'moves tagged leap').toEqual([]);
      api.setRules();
      const control = setUp(api, rulesOf([['Leap'], []], [null, null]), fen);
      expectHeldLeap(api, control.before, 0, null);
      expect(findLegal(control.legal, plain('a1', 'a5', { captures: [sq('a5')], power: 'leap' })), 'control: Ra1xa5!L is legal').toBeDefined();
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('D: the Vault card beside the Leap king is not changed: it still jumps a piece that Leap does not', async () => {
    const { api } = await loadEngine();
    const fen = '4k3/8/8/8/8/8/N7/R3K3 w - - 0 1';
    try {
      const { before, legal } = setUp(api, rulesOf([['Leap', 'Vault'], []], [MUD, null]), fen);
      expectHeldLeap(api, before, 0, 'Leap');
      expect(findLegal(legal, plain('a1', 'a3', { power: 'vault' })), 'Ra1-a3!V over the knight is legal').toBeDefined();
      expect(leapMoves(legal).map(m => api.toLan(before, m)), 'moves tagged leap').toEqual([]);
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('E: a MirrorB copy of Leap gives no move beside the Leap king; in the control it does', async () => {
    const { api } = await loadEngine();
    const copies = (legal: readonly Move[]): Move[] => legal.filter(m => m.via === 'mirrorb');
    const fen = '4k3/7p/8/8/8/8/P7/R3K3 w - - 0 1';
    try {
      const { before, legal } = setUp(api, rulesOf([['MirrorB', 'Leap', 'Freeze'], []], [MUD, null]), fen);
      expectHeldLeap(api, before, 0, 'Leap');
      expect(copies(legal).filter(m => m.power === 'leap').map(m => api.toLan(before, m)), 'MirrorB copies of Leap').toEqual([]);
      expect(copies(legal).filter(m => m.power === 'freeze').length, 'MirrorB copies of Freeze').toBeGreaterThan(0);
      api.setRules();
      const control = setUp(api, rulesOf([['MirrorB', 'Leap', 'Freeze'], []], [null, null]), fen);
      expectHeldLeap(api, control.before, 0, null);
      expect(findLegal(control.legal, plain('a1', 'a3', { power: 'leap', via: 'mirrorb' })), 'control: the MirrorB copy Ra1-a3!L is legal').toBeDefined();
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('F: the side without the Leap king keeps its card move', async () => {
    const { api } = await loadEngine();
    try {
      const { before, legal } = setUp(api, rulesOf([['Leap'], ['Leap']], [MUD, null]), 'r3k3/p7/8/8/8/8/P7/R3K3 b - - 0 1');
      expectHeldLeap(api, before, 1, null);
      expect(findLegal(legal, plain('a8', 'a6', { power: 'leap' })), "Black's Ra8-a6!L is legal").toBeDefined();
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('G: pending.no-twin-move holds on every power move beside the Leap king, and checks more than 0 moves', async () => {
    const { api } = await loadEngine();
    const check = PENDING_CHECKS.find(x => x.id === 'pending.no-twin-move');
    expect(check).toBeDefined();
    try {
      const rules = rulesOf([['Leap', 'Strike'], []], [MUD, null]);
      const { before, legal } = setUp(api, rules, '4k3/8/8/8/8/8/P7/RN2K3 w - - 0 1');
      expectHeldLeap(api, before, 0, 'Leap');
      let applied = 0;
      const fails: string[] = [];
      for (const move of legal.filter(m => m.power)) {
        const after = api.makeMove(before, move);
        const result = check!.check(api, { index: 0, before, move, after, legalBefore: legal }, { patch: rules, legalAfter: api.legalMoves(after) });
        if (result === NOT_APPLICABLE) continue;
        applied++;
        if (result !== null) fails.push(result);
      }
      expect(applied, 'power moves checked').toBeGreaterThan(0);
      expect(fails, 'pending.no-twin-move failures').toEqual([]);
    } finally {
      api.setRules();
    }
  }, 30_000);
});
