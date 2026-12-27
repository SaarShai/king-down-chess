import { describe, expect, it } from 'vitest';
import { FIRST_DEAL } from '../first-deal';
import { DEFAULT_OPTIONS as PLAY, changeDraft, createDraft, dealArmy, rulesFor, rulesOn } from '../interface/play/new-game';
import { gameConfig } from '../rules/game-config';
import type { CardName } from '../rules/rules';
import { mulberry32 } from '../lib/math';
import { dealAgain, wonAtOnce } from './first-turn';
import { fromFen } from '../rules/setup';
import type { MatchSetup } from './index';
import { buildSetup, DEAL_CARDS, DEFAULT_OPTIONS, countedPool, draw, startSetup } from './setup';

const rules = (hand: readonly CardName[]) => gameConfig('match').baseRules(undefined, [...hand], undefined, { defaults: true });
/** The Knight on g1 borrows the move of the Paladin beside it and gives checkmate on a7. */
const LOST = 'AGKBBNNL';

describe('a match that White wins on his first turn', () => {
  it('is seen: Control, a Knight beside a Paladin, a shut-in king', () => {
    expect(wonAtOnce(LOST, rules(['Control', 'Freeze', 'Burn', 'Vault']))).toBe(true);
    expect(wonAtOnce(LOST, rules(['Freeze', 'Burn', 'Vault', 'Haste']))).toBe(false);
    expect(wonAtOnce('RNBQKBNR', rules(['Control', 'Freeze', 'Burn', 'Vault']))).toBe(false);
  });
  it('does not touch the first match of a new player, whatever card he gets', () => {
    for (const card of DEAL_CARDS) expect(wonAtOnce(FIRST_DEAL, rules([card])), card).toBe(false);
  });
  it('is dealt again, and a dealer without a way out stops', () => {
    let deals = 0;
    expect(dealAgain(() => ++deals, n => n < 3)).toBe(3);
    deals = 0;
    expect(dealAgain(() => ++deals, () => true)).toBe(21);
  });
});

/** With these pieces and only these four cards about 1 deal in 80 is won at once. The seeds are such deals. */
const pool = ['L', 'R', 'N', 'B', 'A', 'G'], cardPool: CardName[] = ['Control', 'Freeze', 'Burn', 'Vault'], config = gameConfig('match');
describe('no dealer gives such a match', () => {
  it.each([20, 102, 127, 196, 217])('online: a new match, seed %i', seed => {
    const o = { ...DEFAULT_OPTIONS, arrangement: false, cards: true, pool, single: ['R'], cardPool };
    expect(wonAtOnce(config.drawArmy(mulberry32(seed), countedPool(o)), rules(cardPool))).toBe(true);
    const { army, hand } = draw(o, mulberry32(seed));
    expect(wonAtOnce(army, rules(hand)), army).toBe(false);
  });
  it.each([13, 67, 100, 320, 513])('against the Bot: a new match and another choice of pieces, seed %i', seed => {
    const options = { ...PLAY, pool, seconds: ['N', 'B', 'A'], cardPool }, rng = mulberry32(seed), before = rulesFor('cards', rng, options, 0);
    expect(wonAtOnce(dealArmy(pool, rng, options.seconds), before)).toBe(true);
    const draft = createDraft({ setup: 'cards', level: 'casual', sideChoice: 'light', options }, mulberry32(seed));
    expect(wonAtOnce(draft.back, draft.rules), draft.back).toBe(false);
    // The same seed again, now by a change of the pieces: the cards stay, the army is new.
    const other = changeDraft({ ...draft, options: { ...options, seconds: [] } }, { options }, () => .5);
    expect(wonAtOnce(other.back, other.rules), other.back).toBe(false);
  });
  it('against the Bot: cards and other pieces in one change', () => {
    const plain = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: PLAY }, mulberry32(1)), options = { ...PLAY, pool, seconds: ['N', 'B', 'A'], cardPool };
    for (const seed of [13, 18, 67, 100, 320, 513]) {
      const draft = changeDraft(plain, { setup: 'cards', options }, mulberry32(seed));
      expect(wonAtOnce(draft.back, draft.rules), `${seed} ${draft.back}`).toBe(false);
    }
  });
  it.each([2, 6, 8, 9, 10])('a rematch keeps the army and gets other cards, seed %i', seed => {
    expect(wonAtOnce(LOST, rulesFor('cards', mulberry32(seed), PLAY, 0))).toBe(true);
    expect(wonAtOnce(LOST, rulesOn(LOST, 'cards', mulberry32(seed), PLAY, 0))).toBe(false);
    const { army, hand } = draw({ ...DEFAULT_OPTIONS, arrangement: false, cards: true }, mulberry32(seed), LOST);
    expect([army, wonAtOnce(army, rules(hand))]).toEqual([LOST, false]);
  });
});

it('a quick match that redraws after a Control checkmate still has a Queen', () => {
  const options = { ...PLAY, pool: [...'LANQGB'], seconds: ['N'], cardPool: ['SkyLift', 'Strike', 'Mimic', 'Control'] as CardName[] };
  const rng = mulberry32(2811), original = rulesFor('cards', rng, options, 0);
  const first = dealArmy(options.pool, rng, options.seconds);
  expect(first).toBe('LNANQKGB');
  expect(wonAtOnce(first, original)).toBe(true);
  const draft = createDraft({ setup: 'cards', level: 'casual', sideChoice: 'light', options }, mulberry32(2811));
  expect(draft.back).toContain('Q');
  expect(wonAtOnce(draft.back, draft.rules)).toBe(false);
});

describe('two arranged lineups that let White win on his first turn', () => {
  const army = 'BBNAKGNL', black = 'AGKBBNLN', hand: CardName[] = ['Firewall', 'Freeze', 'Control', 'Strike'];
  const options = { ...DEFAULT_OPTIONS, cards: true };
  const seats = (w: string, b: string) => [{ king: null, order: w }, { king: null, order: b }] as const;
  const rows = (s: MatchSetup) => s.fen ? [s.fen.split('/')[7].slice(0, 8), s.fen.slice(0, 8).toUpperCase()] : [s.backRank, s.backRank];
  const won = (s: MatchSetup) => wonAtOnce(s.backRank ?? fromFen(s.fen!), gameConfig('match').baseRules(undefined, [...s.hand!], undefined, { defaults: true }));

  it('is a real checkmate before the repair', () => expect(won(buildSetup(options, { army, hand }, seats(army, black)))).toBe(true));
  it('keeps both lineups and deals new cards', () => {
    for (let seed = 0; seed < 20; seed++) {
      const start = startSetup(options, { army, hand }, seats(army, black), undefined, mulberry32(seed));
      expect(won(start)).toBe(false); expect(rows(start)).toEqual([army, black]);
      expect(new Set(start.hand).size).toBe(4); expect(start.hand!.every(c => options.cardPool.includes(c))).toBe(true);
    }
  });
  it('draws the lineup of Black again when only these four cards are chosen', () => {
    for (let seed = 0; seed < 20; seed++) {
      const start = startSetup({ ...options, cardPool: hand }, { army, hand }, seats(army, black), undefined, mulberry32(seed));
      expect(won(start)).toBe(false); expect(start.hand).toEqual(hand);
      expect(rows(start)[0]).toBe(army); expect([...rows(start)[1]!].sort()).toEqual([...army].sort());
    }
  });
  it('leaves no first-turn checkmate for any choice of cards that holds Control, also when a king takes March out of the deal', () => {
    for (const cardPool of [[...hand, 'March'], [...hand, 'Burn'], ['Control', 'Flight', 'Vault', 'Freeze', 'March']] as CardName[][]) for (const kingPowers of [false, true]) for (let seed = 0; seed < 40; seed++) {
      const king = kingPowers ? { king: 'Mud', power: 'March' } as const : null, o = { ...options, cardPool, kingPowers };
      const start = startSetup(o, { army, hand }, [{ king, order: army }, { king, order: black }], undefined, mulberry32(seed));
      expect(wonAtOnce(start.backRank ?? fromFen(start.fen!), gameConfig('match').baseRules([king, king], [...start.hand!], undefined, { defaults: true }))).toBe(false);
      expect(rows(start)[0]).toBe(army);
    }
  }, 60_000);
  it('keeps the lineup of Black when a fifth card gives a fair hand', () => {
    for (let seed = 0; seed < 30; seed++) {
      const start = startSetup({ ...options, cardPool: [...hand, 'Burn'] }, { army, hand }, [{ king: null, order: army }, { king: null, order: black }], undefined, mulberry32(seed));
      expect(rows(start)).toEqual([army, black]); expect(start.hand).not.toContain('Control');
    }
  }, 60_000);
  it('changes nothing in a fair start, without cards, or with the seats the other way round', () => {
    for (const [o, d, s] of [[options, hand, seats(black, army)], [options, hand, seats(army, army)], [DEFAULT_OPTIONS, [], seats(army, black)]] as const)
      expect(startSetup(o, { army, hand: [...d] }, s, undefined, () => { throw new Error('no new deal'); })).toEqual(buildSetup(o, { army, hand: [...d] }, s));
  });
});
