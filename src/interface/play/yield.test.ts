import { afterEach, describe, expect, it } from 'vitest';
import { gameBotOptions } from '../../ai/bot-policy';
import { useBrowserNet } from '../../ai/browser-net';
import { setEvalParams } from '../../ai/eval';
import { resetSearchState, search, type SearchResult } from '../../ai/search';
import { Game } from '../../game';
import { DEFAULT_RULES, setRules, type Rules } from '../../rules/rules';
import { FIRST_DEAL } from '../../first-deal';
import matches from './crown-matches.json';
import { crownOffer, YIELD_AGAIN, YIELD_FROM, YIELD_PATIENCE, YIELD_TURNS, type CrownAsk } from './yield';

afterEach(() => { setRules(); setEvalParams(); });
const PLAIN: Rules = { ...DEFAULT_RULES, kings: [null, null], hands: [[], []] };
const thought = (score: number) => ({ score }) as Pick<SearchResult, 'score' | 'shortlist'>;
const LOST = thought(-900);

/**
 * Black, the Bot, walks his king; White, the player, walks his. `turns` counts the turns that the Bot has begun.
 * `take`: White plays this move on the turn before the Bot turn of that number.
 */
function walk(fen: string, turns: number, take?: { lan: string; before: number }): Game {
  const game = new Game('RNBQKBNR', { ...PLAIN, threefold: false, fiftyMove: false });
  game.load(game.context.fromFen(fen));
  const step = (lans: string[]) => {
    const move = game.legal.find(m => lans.includes(game.context.toLan(game.pos, m)));
    if (!move) throw new Error(`no step ${lans}`);
    game.play(move);
  };
  while (game.history.length < 2 * (turns - 1)) {
    step(['Kg8-h8', 'Kh8-g8']);
    step(take && game.history.length === 2 * take.before - 3 ? [take.lan] : ['Kg1-h1', 'Kh1-g1']);
  }
  return game;
}
/** White is a Queen up. The Black king has two safe squares behind his Pawns, and nothing of White hangs. */
const BEATEN = '6k1/5ppp/8/8/8/8/3Q1PPP/6K1 b - - 0 30';
/** The same, two Pawns down only. */
const CLOSE = '6k1/6pp/8/8/8/8/P4PPP/6K1 b - - 0 30';
const ask = (more: Partial<CrownAsk> = {}): CrownAsk => ({ kind: 'bot', bot: 1, thought: LOST, ...more });

describe('the Bot king offers his crown', () => {
  it('asks on his tenth turn, when he has been six points behind for four turns', () => {
    expect([YIELD_FROM, YIELD_TURNS, YIELD_AGAIN]).toEqual([10, 4, 10]);
    expect(crownOffer(walk(BEATEN, 9), ask())).toBeNull();
    expect(crownOffer(walk(BEATEN, 10), ask())).toBe(10);
    expect(crownOffer(walk(BEATEN, 11), ask())).toBe(11);
  });

  it('asks with White too', () => {
    // The same match with the colours changed: the Bot is White, on the move.
    const game = new Game('RNBQKBNR', { ...PLAIN, threefold: false, fiftyMove: false });
    game.load(game.context.fromFen('6k1/3q1ppp/8/8/8/8/5PPP/6K1 w - - 0 30'));
    for (let turn = 1; turn < 10; turn++) {
      expect(crownOffer(game, ask({ bot: 0 }))).toBeNull();
      expect(game.playLan(turn % 2 ? ['Kg1-h1', 'Kg8-h8'] : ['Kh1-g1', 'Kh8-g8'])).toBe(2);
    }
    expect(crownOffer(game, ask({ bot: 0 }))).toBe(10);
  });

  it('gives the same answer after a reload', () => {
    const game = walk(BEATEN, 12), again = new Game('RNBQKBNR', game.rules);
    again.load(again.context.fromFen(BEATEN));
    again.playLan(game.history.map(h => h.lan));
    expect(crownOffer(again, ask())).toBe(crownOffer(game, ask()));
  });

  it('asks once, and after "Play on" not before ten more turns', () => {
    for (const turn of [11, 15, 19]) expect(crownOffer(walk(BEATEN, turn), ask({ askedAt: 10 }))).toBeNull();
    expect(crownOffer(walk(BEATEN, 20), ask({ askedAt: 10 }))).toBe(20);
  });

  it('never asks a person, or in a puzzle, an exercise or the Gauntlet', () => {
    const game = walk(BEATEN, 12);
    for (const kind of ['person', 'puzzle', 'exercise', 'gauntlet'] as const) expect(crownOffer(game, ask({ kind })), kind).toBeNull();
  });

  it('asks only at the start of his own turn, in a running match', () => {
    const game = walk(BEATEN, 12);
    expect(crownOffer(game, ask({ bot: 0 }))).toBeNull();
    game.playLan([game.context.toLan(game.pos, game.legal[0])]);
    expect(crownOffer(game, ask())).toBeNull();
  });

  it('plays on while the board or his own search gives him hope', () => {
    expect(crownOffer(walk(CLOSE, 12), ask())).toBeNull();
    for (const score of [0, -300, -799, 99_990]) expect(crownOffer(walk(BEATEN, 12), ask({ thought: thought(score) })), String(score)).toBeNull();
    // The score of his best move counts, not that of a slip.
    const slip = { score: -900, shortlist: { principalScore: -200 } } as unknown as CrownAsk['thought'];
    expect(crownOffer(walk(BEATEN, 12), ask({ thought: slip }))).toBeNull();
  });

  it('plays on when he can win a piece, also one that Friendly overlooked', () => {
    expect(crownOffer(walk('6k1/2b2ppp/8/8/4R3/8/3Q1PPP/6K1 b - - 0 30', 12), ask())).toBe(12);
    // The Rook stands where the Bishop takes it.
    const free = walk('6k1/2b2ppp/8/4R3/8/8/3Q1PPP/6K1 b - - 0 30', 12);
    expect(free.legal.some(m => free.context.toLan(free.pos, m) === 'Bc7xe5')).toBe(true);
    expect(crownOffer(free, ask())).toBeNull();
  });

  it('does not ask a player who has only minor pieces left', () => {
    // Bishop, Knight and Archer against a lone king: far ahead, but the match often ends in a draw.
    expect(crownOffer(walk('6k1/8/8/8/8/8/2BNA3/6K1 b - - 0 30', 12), ask())).toBeNull();
    expect(crownOffer(walk('6k1/8/8/8/8/8/2BNA1P1/6K1 b - - 0 30', 12), ask())).toBe(12);
  });

  it('leaves the player a mate that is on the board, but not for ever', () => {
    const mated = ask({ thought: thought(-99_998) }), take = { lan: 'Qd2xa5', before: 10 };
    const after = (behind: number) => walk('6k1/5ppp/8/q7/8/8/3Q1PPP/6K1 b - - 0 30', take.before + behind - 1, take);
    expect(crownOffer(after(YIELD_TURNS - 1), ask())).toBeNull();
    expect(crownOffer(after(YIELD_TURNS), ask())).toBe(13);
    expect(crownOffer(after(YIELD_TURNS), mated)).toBeNull();
    expect(crownOffer(after(YIELD_PATIENCE - 1), mated)).toBeNull();
    expect(crownOffer(after(YIELD_PATIENCE), mated)).toBe(17);
  });

  it('leaves the mate to a player who chose "Play on" once', () => {
    const mated = thought(-99_998);
    for (const turn of [20, 24, 30]) {
      expect(crownOffer(walk(BEATEN, turn), ask({ askedAt: 10, thought: mated }))).toBeNull();
      // With no mate on the board the second offer comes as before.
      expect(crownOffer(walk(BEATEN, turn), ask({ askedAt: 10 }))).toBe(turn);
    }
  });
});

/**
 * Matches recorded on 23 December 2026: Friendly, with Black, against a two-ply club player, Focused and Friendly.
 * They are the first 30 matches of the club player and six in which the Bot fell six points behind and still won or
 * drew. The player always played on, so each match also shows what an offer would have given away.
 */
describe('the crown offer in recorded matches', () => {
  it('comes on the recorded turn, and gives away at most one match in twenty that he won or drew', () => {
    useBrowserNet();
    let offers = 0, wrong = 0;
    for (const { player, seed, offer, moves } of matches) {
      const game = new Game(FIRST_DEAL, PLAIN);
      let first: number | null = null;
      for (const lan of ['', ...moves.split(' ')]) {
        if (lan) expect(game.playLan([lan])).toBe(1);
        // The search is slow: ask first whether the board alone rules an offer out.
        if (first !== null || crownOffer(game, ask()) === null) continue;
        const { timeMs: _clock, ...options } = gameBotOptions(game, 'beginner');
        resetSearchState();
        first = crownOffer(game, ask({ thought: search(game.pos, options) }));
      }
      expect(first, `${player} ${seed}`).toBe(offer);
      if (first === null) continue;
      offers++;
      if (game.status !== 'checkmate' || game.pos.turn !== 1) wrong++;
    }
    expect(offers).toBeGreaterThan(20);
    expect(wrong / offers).toBeLessThanOrEqual(0.05);
  }, 60_000);
});
