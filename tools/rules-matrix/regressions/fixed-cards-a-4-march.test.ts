/**
 * Repaired finding cards-a-4-march: a March card beside an always-on March king duplicated a plain pawn double step
 * (the twin a3-a5!M spent the card for the position of the plain a3-a5).
 * The repair: genPowerMovesRaw offers no March card move when the side's king has the always-on March
 * (src/rules/engine.ts, case 'March'); the plain double step from any rank stays.
 * Each case states its precondition: the March card is held and unplayed, and the side's king has March with
 * marchUses 0 (or, in a control case, no king power, so the card branch still runs).
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { PENDING_CHECKS } from '../findings';
import { NOT_APPLICABLE, findLegal, type Api, type Move, type MoveJson, type Position, type Rules } from '../types';

const MUD = { king: 'Mud', power: 'March' } as const;
const rulesOf = (hands: string[][], kings: (typeof MUD | null)[]): Partial<Rules> =>
  ({ hands, kings, marchUses: 0 }) as unknown as Partial<Rules>;
const sq = (name: string): number => (name.charCodeAt(1) - 49) * 8 + name.charCodeAt(0) - 97;
const plain = (from: string, to: string, extra: Partial<MoveJson> = {}): MoveJson => ({ captures: [], from: sq(from), to: sq(to), ...extra });
const marchMoves = (legal: readonly Move[]): Move[] => legal.filter(m => m.power === 'march');

/** Set the rules, read the position, and return its legal moves. */
function setUp(api: Api, rules: Partial<Rules>, fen: string): { before: Position; legal: Move[] } {
  api.setRules(JSON.parse(JSON.stringify(rules)));
  const before = api.fromFen(fen);
  return { before, legal: api.legalMoves(before) };
}

/** The applied precondition: side `c` holds an unplayed March card, and its king has the always-on March (or none). */
function expectHeldMarch(api: Api, before: Position, c: 0 | 1, king: 'March' | null): void {
  expect(api.RULES.hands[c], `side ${c} holds the March card`).toContain('March');
  expect(before.used?.[c] ?? 0, `side ${c} has played no card`).toBe(0);
  if (king === 'March') {
    expect(api.RULES.kings[c]?.power, `side ${c} king has March`).toBe('March');
    expect(api.RULES.marchUses, 'March is always on').toBe(0);
  } else expect(api.RULES.kings[c], `side ${c} has no king power`).toBeNull();
}

describe('rules matrix regression fixed-cards-a-4-march', () => {
  it('A: beside an always-on March king the card gives no move; the plain a3-a5 stays legal', async () => {
    const { api } = await loadEngine();
    try {
      const { before, legal } = setUp(api, rulesOf([['March'], []], [MUD, null]), '4k3/8/8/8/8/P7/8/4K3 w - - 0 1');
      expectHeldMarch(api, before, 0, 'March');
      expect(findLegal(legal, plain('a3', 'a5')), 'plain a3-a5 is legal').toBeDefined();
      expect(findLegal(legal, plain('a3', 'a5', { power: 'march' })), 'a3-a5!M is not legal').toBeUndefined();
      expect(marchMoves(legal).map(m => api.toLan(before, m)), 'moves tagged march').toEqual([]);
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('B (control): with no king power the same card still gives a3-a5!M', async () => {
    const { api } = await loadEngine();
    try {
      const { before, legal } = setUp(api, rulesOf([['March'], []], [null, null]), '4k3/8/8/8/8/P7/8/4K3 w - - 0 1');
      expectHeldMarch(api, before, 0, null);
      expect(findLegal(legal, plain('a3', 'a5', { power: 'march' })), 'a3-a5!M is legal').toBeDefined();
      expect(findLegal(legal, plain('a3', 'a5')), 'plain a3-a5 is not legal off the start rank').toBeUndefined();
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('C: the side without the March king keeps its card move; the March-king side gets none', async () => {
    const { api } = await loadEngine();
    try {
      const { before, legal } = setUp(api, rulesOf([['March'], ['March']], [MUD, null]), '4k3/8/p7/8/8/7P/8/4K3 b - - 0 1');
      expectHeldMarch(api, before, 1, null);
      const black = findLegal(legal, plain('a6', 'a4', { power: 'march' }));
      expect(black, "Black's a6-a4!M is legal").toBeDefined();
      const after = api.makeMove(before, black!);
      expectHeldMarch(api, after, 0, 'March');
      const white = api.legalMoves(after);
      expect(findLegal(white, plain('h3', 'h5')), 'plain h3-h5 is legal').toBeDefined();
      expect(marchMoves(white).map(m => api.toLan(after, m)), 'White moves tagged march').toEqual([]);
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('D: a promoting double step is plain only beside the March king, and tagged in the control', async () => {
    const { api } = await loadEngine();
    const fen = 'k7/8/4P3/8/8/8/8/4K3 w - - 0 1';
    const promotions = (legal: readonly Move[], tagged: boolean): Move[] =>
      legal.filter(m => m.from === sq('e6') && m.to === sq('e8') && m.promo !== undefined && (m.power === 'march') === tagged);
    try {
      const { before, legal } = setUp(api, rulesOf([['March'], []], [MUD, null]), fen);
      expectHeldMarch(api, before, 0, 'March');
      const plainPromos = promotions(legal, false);
      expect(plainPromos.length, 'plain e6-e8 promotions').toBeGreaterThan(0);
      expect(promotions(legal, true).map(m => api.toLan(before, m)), 'e6-e8=X!M twins').toEqual([]);
      api.setRules();
      const control = setUp(api, rulesOf([['March'], []], [null, null]), fen);
      expectHeldMarch(api, control.before, 0, null);
      expect(promotions(control.legal, true).length, 'control: tagged e6-e8 promotions').toBe(plainPromos.length);
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('E: a MirrorB copy of March gives no move beside the March king; MirrorB still copies another card', async () => {
    const { api } = await loadEngine();
    const fen = '4k3/p7/8/8/8/P7/8/4K3 w - - 0 1';
    const copies = (legal: readonly Move[]): Move[] => legal.filter(m => m.via === 'mirrorb');
    try {
      const { before, legal } = setUp(api, rulesOf([['MirrorB', 'March', 'Freeze'], []], [MUD, null]), fen);
      expectHeldMarch(api, before, 0, 'March');
      expect(copies(legal).filter(m => m.power === 'march').map(m => api.toLan(before, m)), 'MirrorB copies of March').toEqual([]);
      expect(copies(legal).filter(m => m.power === 'freeze').length, 'MirrorB copies of Freeze').toBeGreaterThan(0);
      api.setRules();
      const control = setUp(api, rulesOf([['MirrorB', 'March', 'Freeze'], []], [null, null]), fen);
      expectHeldMarch(api, control.before, 0, null);
      expect(findLegal(control.legal, plain('a3', 'a5', { power: 'march', via: 'mirrorb' })), 'control: the MirrorB copy a3-a5!M is legal').toBeDefined();
    } finally {
      api.setRules();
    }
  }, 30_000);

  it('F: pending.no-twin-move holds on every power move beside the March king, and checks more than 0 moves', async () => {
    const { api } = await loadEngine();
    const check = PENDING_CHECKS.find(x => x.id === 'pending.no-twin-move');
    expect(check).toBeDefined();
    try {
      const rules = rulesOf([['March', 'Strike'], []], [MUD, null]);
      const { before, legal } = setUp(api, rules, '4k3/8/8/8/8/P7/8/1N2K3 w - - 0 1');
      expectHeldMarch(api, before, 0, 'March');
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
