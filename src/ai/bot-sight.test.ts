import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_DEAL } from '../first-deal';
import { Game } from '../game';
import { mulberry32 } from '../gauntlet/rng';
import { P, typeOf } from '../rules/engine';
import { DEFAULT_RULES, setRules, type Rules } from '../rules/rules';
import { botSearchOptions, gameBotOptions, legalBotMove } from './bot-policy';
import { alarmed, FINISH_DEPTH, FINISH_LEAD, materialLead, seenMoves, SIGHT } from './bot-sight';
import { FEEL_PROFILES, GENTLE_PROFILE } from './feel';
import { moveMotif, threatMotif } from './perception';
import { SHIPPED_VALUES } from './piece-values';
import { resetSearchState, search, searchOwned, type SearchOptions } from './search';

afterEach(() => setRules());
const PLAIN: Rules = { ...DEFAULT_RULES, kings: [null, null], hands: [[], []] };
function at(fen: string, ...lans: string[]): Game {
  const game = new Game('RNBQKBNR', PLAIN);
  game.load(game.context.fromFen(fen));
  expect(game.playLan(lans)).toBe(lans.length);
  return game;
}
const lans = (game: Game, moves = game.legal) => moves.map(m => game.context.toLan(game.pos, m));
const unclocked = ({ timeMs: _timeMs, ...options }: SearchOptions): SearchOptions => options;

/** Black is a Queen and a Rook ahead; and the same board with level material. */
const AHEAD = '3qk3/r4ppp/8/8/8/8/5PPP/6K1 b - - 0 20', LEVEL = '3qk3/r4ppp/8/8/8/8/5PPP/R1Q3K1 b - - 0 20';

describe('what the Bot of an ordinary match sees', () => {
  it('counts material for one side', () => {
    expect(materialLead(at(AHEAD).pos, 1)).toBe(933 + 449);
    expect(materialLead(at(AHEAD).pos, 0)).toBe(-933 - 449);
    expect(materialLead(at(LEVEL).pos, 1)).toBe(0);
  });

  it('Friendly overlooks a free piece more often than he takes it', () => {
    // The Bishop on b5 hangs to the pawn on a6.
    const game = at('4k3/5ppp/p7/1b6/8/8/5PPP/1R4K1 w - - 0 20');
    const take = (moves = game.legal) => lans(game, moves).includes('Rb1xb5');
    let seen = 0;
    for (let seed = 0; seed < 2000; seed++) seen += Number(take(seenMoves(game, seed)));
    expect(take()).toBe(true);
    expect(seen / 2000).toBeGreaterThan(SIGHT.plain * SIGHT.ahead - 0.05);
    expect(seen / 2000).toBeLessThan(0.5);
  });

  it('always sees a loud piece: it attacks a Rook, can capture with check, or is a Pawn about to promote', () => {
    const sure = (fen: string, lan: string) => {
      const game = at(fen);
      for (let seed = 0; seed < 300; seed++) expect(lans(game, seenMoves(game, seed)), fen).toContain(lan);
    };
    sure('r3k3/1B1r1ppp/8/8/8/8/5PPP/6K1 b - - 0 20', 'Rd7xb7');
    sure('4k3/2P3pp/3b4/8/8/8/5PPP/6K1 b - - 0 20', 'Bd6xc7');
    sure('4k3/1p1p2pp/2P5/8/8/8/5PPP/6K1 b - - 0 20', 'b7xc6');
    // Recorded match 1273: the Knight on b5 is about to fork on c7.
    sure('qr1akbbs/ppppp3/3n2pp/1N3p2/8/1P1P4/P1P1PPPP/QR1AKBBS b - - 1 5', 'Nd6xb5');
  });

  it('always sees each move out of check, and mate', () => {
    const check = at('4k3/4Q3/8/8/8/8/8/6K1 b - - 0 20'), mateNext = at('6k1/r4ppp/8/8/8/8/5PPP/R5K1 b - - 0 20');
    for (let seed = 0; seed < 300; seed++) {
      expect(seenMoves(check, seed)).toBeUndefined();
      expect(lans(mateNext, seenMoves(mateNext, seed))).toContain('Ra7xa1');
    }
  });

  it('makes no gentle mistake when he can take back, or when his Queen is attacked', () => {
    const recapture = at('4k3/5ppp/p7/1n6/8/3B4/5PPP/6K1 w - - 0 20', 'Bd3xb5'), queen = at('q3k3/5ppp/8/8/8/5B2/5PPP/6K1 b - - 0 20');
    const calm = at('4k3/5ppp/p7/8/8/3B4/5PPP/6K1 b - - 0 20');
    expect([recapture, queen, calm].map(alarmed)).toEqual([true, true, false]);
    for (const game of [recapture, queen]) {
      const options = gameBotOptions(game, 'beginner');
      expect(options.candidates?.gentle).toBeUndefined();
      expect(options.rootMoves).toBeUndefined();
    }
    expect(gameBotOptions(calm, 'beginner').candidates?.gentle).toBe(true);
  });
});

describe('the plan of an ordinary match', () => {
  const plain = (game: Game, skill: 'beginner' | 'casual' | 'club' | 'strong', boss?: Parameters<typeof gameBotOptions>[3]) => {
    const options = gameBotOptions(game, skill, undefined, boss);
    const { history, historyIds, ...plan } = options;
    expect(history).toHaveLength(game.history.length);
    expect(historyIds).toHaveLength(game.history.length);
    return { plan, before: botSearchOptions(skill, options.candidates?.seed ?? 0, { ply: game.pos.ply }, options.candidates?.archetype, options.candidates?.king) };
  };

  it('Fierce, Sovereign Boss and the Gauntlet keep their plan, ahead or level', () => {
    for (const fen of [AHEAD, LEVEL]) {
      for (const skill of ['club', 'strong'] as const) { const { plan, before } = plain(at(fen), skill); expect(plan).toEqual(before); }
      for (const skill of ['beginner', 'casual', 'club', 'strong'] as const) {
        const { plan, before } = plain(at(fen), skill, { archetype: 'iron-vanguard', salt: 'g' });
        expect(plan).toEqual(before);
      }
    }
  });

  it('Friendly and Focused hunt the king from a lead of five Pawns, inside their clock', () => {
    expect(FINISH_LEAD).toBe(500);
    for (const skill of ['beginner', 'casual'] as const) {
      expect(plain(at(AHEAD), skill).plan).toEqual({ timeMs: FEEL_PROFILES[skill].timeCapMs, maxDepth: FINISH_DEPTH, finish: true });
      expect(plain(at(LEVEL), skill).plan.finish).toBeUndefined();
    }
    const { plan, before } = plain(at(LEVEL), 'casual');
    expect(plan).toEqual({ ...before, candidates: { ...before.candidates, steady: true } });
    expect(gameBotOptions(at(LEVEL), 'beginner').candidates).toMatchObject({ gentle: true, steady: true, skill: 'beginner', margin: GENTLE_PROFILE.slipMax });
  });

  it('refuses the gentle profile and the steady choice for another level', () => {
    const { pos } = at(LEVEL);
    for (const skill of ['club', 'strong'] as const) {
      expect(() => search(pos, { maxDepth: 1, candidates: { k: 6, margin: 75, skill, seed: 1, steady: true } })).toThrow('Invalid search candidate request');
    }
    expect(() => search(pos, { maxDepth: 1, candidates: { k: 6, margin: 300, skill: 'club', seed: 1, gentle: true } })).toThrow('Invalid search candidate request');
  });

  it('a careless slip may cost more than a gentle one, only for Friendly and only up to its limit', () => {
    // From a played match: the h-Pawn attacks his Rook on g8. A gentle slip still saves it, a careless one can overlook it.
    const game = at('6rs/k1qp3P/p7/2P5/5PP1/2P1P3/6B1/2A1K2S b - - 0 38'), { pos } = game, rook = 62, request = { k: 6, margin: 560, skill: 'beginner', gentle: true } as const;
    const leaves = (careless?: number) => Array.from({ length: 30 }, (_, seed) => game.context.makeMove(pos, search(pos, { maxDepth: 2, candidates: { ...request, seed, ...(careless && { careless }) } }).move!))
      .filter(after => after.board[rook] === pos.board[rook] && game.context.legalMoves(after).some(m => m.captures.includes(rook))).length;
    expect(leaves()).toBe(0); expect(leaves(560)).toBeGreaterThan(0); expect(leaves(560)).toBeLessThan(30);
    for (const wrong of [{ gentle: undefined }, { careless: 200 }, { careless: 2000 }, { careless: 400.5 }, { often: 0 }, { often: 101 }, { often: 87.5 }, { careless: undefined, often: 88 }]) {
      expect(() => search(pos, { maxDepth: 1, candidates: { ...request, seed: 1, careless: 560, ...wrong } })).toThrow('Invalid search candidate request');
    }
  });
});

describe('the king hunt', () => {
  /** Recorded self-play matches of Friendly (23 December 2026), at the moment his lead of six points became final. */
  const WON = [
    '3bk2s/4npp1/q1ppa2p/5P2/8/PN4Q1/5B1P/4K2S b - - 0 21', '1r1akbbs/p1ppp2p/6p1/5p2/2pPn3/1P2P2P/PR4P1/QKNq1BBS b - - 1 16',
    '8/3kp3/2ap3p/P7/1K1b2p1/3A4/8/8 b - - 1 47', '8/8/8/3q1k1p/7K/8/8/8 b - - 1 78', 'n2qkb2/p3p1p1/2p4p/8/8/P4S2/R2P4/2K5 b - - 0 29',
    '8/3b2b1/8/2p1k2p/2P1P3/2K5/2B5/7q b - - 1 52', '6b1/3k3p/3Ps3/8/A3p1p1/8/5S1K/1r6 b - - 1 59', '1r5s/6pp/1p1a1p1k/p2B1P2/P3A3/4p1PP/8/7K b - - 1 44',
    '8/8/1p6/1P2S3/K1s3k1/8/8/5q2 b - - 1 89', '8/R2pk1s1/4p3/6P1/3a4/5P2/2b5/7K b - - 1 48', 'q1na1b2/5k1s/p4ppp/4r3/1Pp5/2P1Q2P/P1PA1BP1/1R2K3 b - - 1 20',
  ];
  it('ends won matches in clearly fewer turns than the plain two-ply search', () => {
    /** Turns until the Bot mates a player who captures what he can; 40 when he does not. */
    const turns = (fen: string, finish: boolean) => {
      const game = at(fen), rng = mulberry32(7);
      for (let turn = 1; turn <= 40; turn++) {
        resetSearchState();
        const history = game.history.map(h => game.context.positionKey(h.pos)), historyIds = game.history.map(h => game.context.repetitionIdentity(h.pos));
        game.play(legalBotMove(game, search(game.pos, { maxDepth: finish ? 4 : 2, history, historyIds, finish }).move)!);
        if (game.status !== 'playing') return game.status === 'checkmate' ? turn : 40;
        const worth = game.legal.map(m => m.captures.reduce((sum, sq) => sum + (SHIPPED_VALUES[typeOf(game.pos.board[sq])] ?? 0), 0) + rng() * 100);
        game.play(game.legal[worth.indexOf(Math.max(...worth))]);
        if (game.status !== 'playing') return 40;
      }
      return 40;
    };
    const total = (finish: boolean) => WON.reduce((sum, fen) => sum + turns(fen, finish), 0);
    expect(total(true)).toBeLessThan(0.8 * total(false));
  }, 60_000);

  it('leaves nothing behind for the next plain search of the same game', () => {
    const game = at(WON[0]), owner = {}, plan = { maxDepth: 2 };
    const run = (finish: boolean, own: object = owner) => {
      const { move, score } = searchOwned(own, game.rules, game.pos, { ...plan, ...(finish && { finish }) });
      return { move, score };
    };
    resetSearchState();
    const fresh = run(false, {});
    run(false);
    const hunted = run(true);
    expect(hunted.score).not.toBe(fresh.score);
    expect(run(false)).toEqual(fresh);
  });

  it('changes no search that does not ask for it', () => {
    const { pos } = at('3qk3/r4ppp/8/8/8/8/3BRPPP/6K1 b - - 0 20'), run = (options: SearchOptions) => { resetSearchState(); const { score, nodes, move } = search(pos, { maxDepth: 3, ...options }); return { score, nodes, move }; };
    const before = run({});
    expect(run({ finish: true }).score).not.toBe(before.score);
    expect(run({})).toEqual(before);
  });
});

it('Friendly slips by less than a Rook, and never puts a piece where a plain capture takes it', () => {
  let slips = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const game = new Game(FIRST_DEAL, PLAIN), rng = mulberry32(seed);
    while (game.status === 'playing' && game.history.length < 24) {
      if (game.pos.turn === 0) { game.play(game.legal[Math.floor(rng() * game.legal.length)]); continue; }
      resetSearchState();
      const result = search(game.pos, unclocked(gameBotOptions(game, 'beginner'))), move = legalBotMove(game, result.move)!;
      const loss = (result.shortlist?.principalScore ?? result.score) - result.score;
      expect(loss).toBeLessThan(GENTLE_PROFILE.slipMax);
      if (loss > GENTLE_PROFILE.slipMin) {
        slips++;
        const after = game.context.makeMove(game.pos, move);
        const plain = game.context.legalMoves(after).some(r => r.captures.includes(move.to) && !moveMotif(after, r));
        if (typeOf(after.board[move.to]) !== P && plain) expect(threatMotif(game.pos, move)).toBeDefined();
      }
      game.play(move);
    }
  }
  expect(slips).toBeGreaterThan(5);
}, 60_000);

describe('the human choice on a slow phone', () => {
  /** Matches of random White moves: each reply of the Bot, with the page's own options, on a clock that `read` drives; undefined: no clock. */
  function replies(skill: 'beginner' | 'casual', read?: (reads: number) => number) {
    const rows: { move: string; best: string; ms: number }[] = [];
    let reads = 0;
    const clock = read && vi.spyOn(performance, 'now').mockImplementation(() => read(reads++));
    try {
      for (let seed = 1; seed <= 3; seed++) {
        const game = new Game(FIRST_DEAL, PLAIN), rng = mulberry32(seed);
        while (game.status === 'playing' && game.history.length < 24) {
          if (game.pos.turn === 0) { game.play(game.legal[Math.floor(rng() * game.legal.length)]); continue; }
          const options = gameBotOptions(game, skill), plan = { ...options, workClock: true };
          if (options.finish) break; // the king hunt has no human choice
          resetSearchState();
          const free = clock ? undefined : unclocked(plan);
          reads = 0;
          const result = search(game.pos, free ?? plan), ms = read ? read(reads) : 0;
          rows.push({ move: game.context.toLan(game.pos, result.move!), best: game.context.toLan(game.pos, result.shortlist?.principalMove ?? result.move!), ms });
          // Both runs go on with the move of the fast one, so each reply has the same position.
          resetSearchState();
          clock?.mockImplementation(() => 0);
          game.play(legalBotMove(game, search(game.pos, unclocked(options)).move)!);
          clock?.mockImplementation(() => read!(reads++));
        }
      }
    } finally { clock?.mockRestore(); }
    return rows;
  }

  it.each(['beginner', 'casual'] as const)('%s makes the same choice as on a fast laptop, inside his clock', skill => {
    // A read each 0.6 ms: the stage of the human choice needs far more than 24 ms, and the whole reply less than the clock of the level.
    const fast = replies(skill), slow = replies(skill, reads => reads * 0.6);
    expect(fast.filter(row => row.move !== row.best).length).toBeGreaterThan(skill === 'beginner' ? 10 : 3);
    expect(slow.map(row => row.move)).toEqual(fast.map(row => row.move));
    expect(Math.max(...slow.map(row => row.ms))).toBeLessThan(FEEL_PROFILES[skill].timeCapMs);
  }, 60_000);

  it('still answers inside the clock of the level when the phone is far too slow', () => {
    const crawl = replies('beginner', reads => reads * 8);
    expect(Math.max(...crawl.map(row => row.ms))).toBeLessThan(FEEL_PROFILES.beginner.timeCapMs + 100);
  }, 60_000);
});

it('keeps every lineup promotion visible to Friendly even when the pawn captures a quiet piece', () => {
  const game = new Game('MKGOLQAS', { promotionSet: 'lineup:MKGOLQAS:MKGOLQAS' });
  game.load(game.context.fromFen('1n5k/P7/8/8/8/8/8/7K w - - 0 1'));
  for (let seed = 0; seed < 32; seed++) {
    const seen = seenMoves(game, seed) ?? game.legal;
    expect(seen.filter(move => move.promo && move.captures.length)).toHaveLength(7);
  }
});

it('Friendly remembers the capture he prepared with Gift Ring, even after a quiet reply', () => {
  const game = new Game('RNBQKBNR', { ...PLAIN, hands: [['GiftRing'], []] });
  game.load(game.context.fromFen('7k/8/8/3b4/4P3/8/8/3RR2K w - - 0 1'));
  expect(game.playLan(['!GR:e4'])).toBe(1);
  const sees = (lan: string) => {
    for (let seed = 0; seed < 12; seed++) expect(lans(game, seenMoves(game, seed))).toContain(lan);
  };
  sees('Re1xe4');
  expect(game.playLan(['Re1xe4', 'Kh8-g8'])).toBe(2);
  sees('Rd1xd5');
});

it('keeps a prepared Archer shot visible after the reply and a new free action', () => {
  const g = new Game('RNBQKBNR', { ...PLAIN, markFree: true, hands: [['GiftRing', 'Firewall'], []] });
  g.load(g.context.fromFen('7k/8/8/3p4/4P3/3A4/8/7K w - - 0 1'));
  expect(g.playLan(['!GR:e4', '--', 'Kh8-g8', '!P'])).toBe(4);
  const target = g.legal.find(m => m.captures.length && m.from === m.to)!;
  expect(target).toBeDefined();
  const plan = gameBotOptions(g, 'beginner');
  expect(plan.candidates?.giftTargets).toContain(target.captures[0]);
  expect(plan.rootMoves ?? g.legal).toContain(target);
  expect(gameBotOptions(g, 'casual').candidates?.giftTargets).toBeUndefined();
  expect(g.playLan(['--', 'Kg8-h8'])).toBe(2);
  expect(gameBotOptions(g, 'beginner').candidates?.giftTargets).toBeUndefined();
});
