import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./motion', () => ({ calm: () => true, ms: () => 0, token: () => '' }));
import { Game } from '../../game';
import { DEFAULT_RULES, setRules, type Rules } from '../../rules/rules';
import { parseSq, type Move } from '../../rules/engine';
import type { CoachVerdict, PlyGrade, WhatIfReport } from '../../ai/what-if-coach';
import { WHAT_IF_PAIR_CHARS, createCoachHost, roundOf, whatIfLine } from './what-if';
import { whatIfEnabled } from './new-game';

const PLAIN: Rules = { ...DEFAULT_RULES, kings: [null, null], hands: [[], []] };
afterEach(() => setRules());

/** A short game: White (the player) plays Nh5-f4, Bot Brain plays g7-g6, White plays h2-h3, Bot Brain plays Ra8-a1. */
function played(): Game {
  const game = new Game('RNBQKBNR', PLAIN);
  game.load(game.context.fromFen('r5k1/5p1p/6p1/7N/8/8/5PPP/6K1 w - - 0 1'));
  for (const lan of ['Nh5-f4', 'g6-g5', 'h2-h3', 'Ra8-a1']) game.play(move(game, lan));
  return game;
}
function move(game: Game, lan: string): Move {
  const m = game.legal.find(x => game.context.toLan(game.pos, x) === lan);
  if (!m) throw new Error(`${lan} is not legal`);
  return m;
}
const better = (game: Game, ply: number, lan: string) => {
  const pos = game.history[ply].pos;
  return game.context.legalMoves(pos).find(x => game.context.toLan(pos, x) === lan)!;
};
function grade(game: Game, ply: number, more: Partial<PlyGrade> = {}): PlyGrade {
  return {
    cacheKey: `k${ply}`, ply, moveNumber: 1, side: 0, lan: game.history[ply].lan, bestLan: 'g2-g3', bestMove: better(game, ply, 'g2-g3'),
    depth: 3, confirmedDepth: null, bestScore: -120, playedScore: -900, bestWin: 0.4, playedWin: 0.03, winDrop: 0.37, cpLoss: 780,
    mateKind: null, bestMateIn: null, playedMateIn: null, terminal: null, stalemateBlunder: false, incomplete: false, confidence: 'Clear', ...more,
  };
}
const report = (verdict: CoachVerdict, complete = true): WhatIfReport =>
  ({ verdict, grades: [], totalPlayerPlies: 2, gradedPlayerPlies: complete ? 2 : 1, cacheHits: 2, revealedInMs: 4, complete });
const point = (g: PlyGrade, tag: 'allowedMate' | 'missedMate' | 'stalemateBlunder' | 'blunder', confidence: 'Proven' | 'Clear' | 'Likely'): CoachVerdict =>
  ({ kind: 'turningPoint', confidence, tag, grade: g, headline: 'x', detail: 'x', timeline: [] });
const clean = (confidence: 'Clear' | 'Likely'): CoachVerdict => ({ kind: 'clean', confidence, headline: 'x', detail: 'x', timeline: [] });

describe('the What If line (one case for each row of the copy table)', () => {
  const game = played(), h = game.history;
  // House words, checked on each line where it is made: no take or computer, no percentages, no move codes.
  const houseWords = (line: string) => {
    expect(line).not.toMatch(/\b(take|takes|taken|took|computer)\b/i);
    expect(line).not.toMatch(/%|blunder/i);
    expect(line).not.toMatch(/[a-h][1-8]-[a-h][1-8]/);
    expect(line).toMatch(/^What if\? /);
  };
  const say = (r: WhatIfReport) => { const line = whatIfLine(r, h); if (line) houseWords(line); return line; };

  it('counts rounds as the turns log does', () => {
    expect([0, 1, 2, 3].map(ply => roundOf(h, ply))).toEqual([1, 1, 2, 2]);
    // Bot Brain moves first: its turn is round 1, and the player's first turn is round 1 too.
    const dark = new Game('RNBQKBNR', PLAIN); dark.load(dark.context.fromFen('r5k1/5p1p/6p1/7N/8/8/5PPP/6K1 b - - 0 1'));
    for (const lan of ['g6-g5', 'Nh5-f4']) dark.play(move(dark, lan));
    expect(roundOf(dark.history, 1)).toBe(1);
  });

  it('allowed mate (proven)', () => {
    expect(say(report(point(grade(game, 2, { mateKind: 'allowedMate' }), 'allowedMate', 'Proven'))))
      .toBe('What if? Round 2: Your Pawn moves from h2 to h3. Bot Brain then had a forced checkmate. Better: Your Pawn moves from g2 to g3.');
  });
  it('missed mate (proven)', () => {
    expect(say(report(point(grade(game, 0, { mateKind: 'missedMate' }), 'missedMate', 'Proven'))))
      .toBe('What if? Round 1: you had a forced checkmate. Better: Your Pawn moves from g2 to g3.');
  });
  it('stalemate from a won game', () => {
    expect(say(report(point(grade(game, 0, { stalemateBlunder: true }), 'stalemateBlunder', 'Proven'))))
      .toBe('What if? Round 1: Your Knight moves from h5 to f4. That gave a stalemate in a winning game. Better: Your Pawn moves from g2 to g3.');
  });
  it('single turning point, clear', () => {
    expect(say(report(point(grade(game, 0), 'blunder', 'Clear'))))
      .toBe('What if? Round 1 turned the game: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
  });
  it('single turning point, likely', () => {
    expect(say(report(point(grade(game, 2), 'blunder', 'Likely'))))
      .toBe('What if? Round 2 probably turned the game: Your Pawn moves from h2 to h3. Better: Your Pawn moves from g2 to g3.');
  });
  it('a mate that is not proven reads as a turning point', () => {
    expect(say(report(point(grade(game, 2, { mateKind: 'allowedMate' }), 'allowedMate', 'Likely'))))
      .toBe('What if? Round 2 probably turned the game: Your Pawn moves from h2 to h3. Better: Your Pawn moves from g2 to g3.');
  });
  it('turning stretch', () => {
    const stretch = (plies: number[], confidence: 'Clear' | 'Likely' = 'Clear'): CoachVerdict => ({ kind: 'turningStretch', confidence, startMove: 1, endMove: 2, plies, grades: [], worstGrade: grade(game, 0),
      stretchWinDrop: 0.3, netWinDrop: 0.3, totalCpLoss: 300, headline: 'x', detail: 'x', timeline: [] });
    expect(say(report(stretch([0, 2])))).toBe('What if? Rounds 1 to 2 slowly turned the game.');
    // Several steps of one turn are one round.
    expect(say(report(stretch([2, 2])))).toBe('What if? Round 2 slowly turned the game.');
    // A stretch that no grade confirms reads as a Likely turning point does.
    expect(say(report(stretch([0, 2], 'Likely')))).toBe('What if? Rounds 1 to 2 probably turned the game.');
    expect(say(report(stretch([2, 2], 'Likely')))).toBe('What if? Round 2 probably turned the game.');
    // A won or drawn game did not turn against the player.
    expect(whatIfLine(report(stretch([0, 2])), h, false, 'win')).toBeNull();
    expect(whatIfLine(report(stretch([0, 2])), h, false, 'draw')).toBeNull();    // An incomplete report shows no stretch: its rounds change with the turns graded.
    expect(whatIfLine(report(stretch([0, 2]), true), h)).toBe('What if? Rounds 1 to 2 slowly turned the game.');
    expect(whatIfLine(report(stretch([0, 2]), false), h)).toBeNull();
  });
  it('an incomplete report keeps only the facts about one move', () => {
    const blunder = point(grade(game, 0), 'blunder', 'Clear');
    expect(whatIfLine(report(blunder, true), h)).toBe('What if? Round 1 turned the game: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
    expect(whatIfLine(report(blunder, false), h)).toBeNull();
    expect(whatIfLine(report(point(grade(game, 2, { mateKind: 'allowedMate' }), 'allowedMate', 'Proven'), false), h))
      .toBe('What if? Round 2: Your Pawn moves from h2 to h3. Bot Brain then had a forced checkmate. Better: Your Pawn moves from g2 to g3.');
  });
  it('clean and complete', () => {
    expect(say(report(clean('Clear')))).toBe('What if? No single move turned the game.');
  });
  it('a turning point on a won or drawn game gives no line', () => {
    const blunder = report(point(grade(game, 0), 'blunder', 'Clear'));
    expect(whatIfLine(blunder, h, false, 'win')).toBeNull();
    expect(whatIfLine(blunder, h, false, 'draw')).toBeNull();
    expect(whatIfLine(blunder, h, false, 'loss')).toBe('What if? Round 1 turned the game: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
  });
  it('clean but incomplete: no line', () => {
    // The complete flag alone decides: a Clear clean verdict on a partly graded report says nothing.
    expect(whatIfLine(report(clean('Clear'), false), h)).toBeNull();
    expect(whatIfLine(report(clean('Likely'), false), h)).toBeNull();
    // Every turn graded, but a search ran out of time: the coach says Likely, and the page says nothing.
    expect(whatIfLine(report(clean('Likely'), true), h)).toBeNull();
  });
  it('a long pair of steps leaves out "Better: …"; a pass or no better step says less', () => {
    const promo = new Game('RNBQKBNR', PLAIN); promo.load(promo.context.fromFen('rn4k1/P7/8/8/8/8/8/6K1 w - - 0 1'));
    const [first, second] = promo.legal.filter(m => m.to === parseSq('b8') && m.promo != null);
    promo.play(first);
    const long = { ...grade(promo, 0), lan: promo.history[0].lan, bestMove: second };
    const line = whatIfLine(report(point(long, 'blunder', 'Clear')), promo.history)!;
    houseWords(line);
    expect(line).toMatch(/^What if\? Round 1 turned the game: Your Pawn captures the Knight on b8 and ends on b8 and becomes an? \w+\.$/);
    expect(line.length - 'What if? Round 1 turned the game: '.length).toBeLessThanOrEqual(WHAT_IF_PAIR_CHARS);
    const pass = { ...h[0], move: { ...h[0].move, pass: true } };
    expect(whatIfLine(report(point(grade(game, 0), 'blunder', 'Clear')), [pass, ...h.slice(1)])).toBe('What if? Round 1 turned the game. Better: Your Pawn moves from g2 to g3.');
    expect(say(report(point({ ...grade(game, 0), bestMove: null }, 'blunder', 'Clear')))).toBe('What if? Round 1 turned the game: Your Knight moves from h5 to f4.');
  });
  it('a missed mate keeps a short better step after a long played step it does not show', () => {
    const promo = new Game('RNBQKBNR', PLAIN); promo.load(promo.context.fromFen('rn4k1/P7/8/8/8/8/8/6K1 w - - 0 1'));
    const first = promo.legal.find(m => m.to === parseSq('b8') && m.promo != null)!;
    const short = promo.legal.find(m => promo.context.toLan(promo.pos, m) === 'Kg1-f2')!;
    promo.play(first);
    const missed = { ...grade(promo, 0, { mateKind: 'missedMate' }), lan: promo.history[0].lan, bestMove: short };
    const line = whatIfLine(report(point(missed, 'missedMate', 'Proven')), promo.history)!;
    houseWords(line);
    expect(line).toBe('What if? Round 1: you had a forced checkmate. Better: Your King moves from g1 to f2.');
  });
});

describe('the coach host', () => {
  it('loads the coach once, holds and releases it idempotently, and stops for good', async () => {
    const seam = { hold: vi.fn(), onMoveCommitted: vi.fn(), onPlayerInteract: vi.fn(), reveal: vi.fn(() => report(clean('Clear'))), dispose: vi.fn() };
    let resolve!: (value: unknown) => void;
    const loaded = new Promise(r => { resolve = r; });
    const game = played();
    const host = createCoachHost(game, 0, { think: vi.fn() }, () => loaded.then(() => ({
      warmCoachSearch: vi.fn(), createBrowserCoachSeam: () => seam, createEngineCoachRunner: vi.fn(() => ({ search: vi.fn() })),
    })) as never);
    host.hold(true); // Bot Brain thinks before the coach module has loaded
    host.committed();
    resolve(undefined); await loaded; await Promise.resolve(); await Promise.resolve();
    expect(seam.hold).toHaveBeenCalledWith(true);
    expect(seam.onMoveCommitted).toHaveBeenCalledWith(game, 0);
    host.hold(false); host.interact();
    expect(seam.hold).toHaveBeenLastCalledWith(false);
    host.committed();
    expect(seam.onMoveCommitted).toHaveBeenCalledTimes(2);
    expect(seam.onPlayerInteract).toHaveBeenCalledTimes(1);
    expect(host.reveal()?.verdict.kind).toBe('clean');
    expect(seam.dispose).toHaveBeenCalledTimes(1);
    expect(host.reveal()).toBeNull(); // stopped: a second reveal finds nothing
    host.committed(); host.interact(); host.stop();
    expect(seam.onMoveCommitted).toHaveBeenCalledTimes(2);
    expect(seam.dispose).toHaveBeenCalledTimes(1);
  });

  it('a host stopped before its module loads never starts the coach', async () => {
    const make = vi.fn();
    const host = createCoachHost(played(), 0, { think: vi.fn() }, async () => ({ warmCoachSearch: vi.fn(), createBrowserCoachSeam: make, createEngineCoachRunner: vi.fn() }) as never);
    host.stop();
    await Promise.resolve(); await Promise.resolve();
    expect(make).not.toHaveBeenCalled();
    expect(host.reveal()).toBeNull();
  });

  it('skips coach startup unless ?whatif=1 is enabled on the desktop wide layout', () => {
    expect(whatIfEnabled('')).toBe(false);
    expect(whatIfEnabled('?whatif=0')).toBe(false);
    expect(whatIfEnabled('?whatif=1')).toBe(true);
    const mainSrc = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    expect(mainSrc).toMatch(/const coachable = \(\) => whatIfEnabled\(\) && .*screen\?\.dataset\.layout === 'wide'/);
  });
});
