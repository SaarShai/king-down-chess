import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('./motion', () => ({ calm: () => true, ms: () => 0, token: () => '' }));
import { Game } from '../../game';
import { DEFAULT_RULES, setRules, type Rules } from '../../rules/rules';
import { parseSq, type Move } from '../../rules/engine';
import type { CoachVerdict, PlyGrade, TrapMeter, TrapReply, WhatIfReport } from '../../ai/what-if-coach';
import type { CandidateRequest, SearchOptions, SearchResult } from '../../ai/search';
import { moveOf } from './move-count';
import { sentence } from './texts';
import {
  COACH_MAX_OVERLAP_MS, COACH_OPTIONS, WHAT_IF_PAIR_CHARS, WHAT_IF_TRAP_LINE_CHARS, WHAT_IF_TRAP_METER,
  createCoachHost, plainBotScore, trapClause, whatIfLine,
} from './what-if';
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
  ({ kind: 'turningPoint', confidence, tag, grade: g, headline: 'x', detail: 'x', timeline: [], decidedMates: [] });
const clean = (confidence: 'Clear' | 'Likely'): CoachVerdict => ({ kind: 'clean', confidence, headline: 'x', detail: 'x', timeline: [], decidedMates: [] });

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

  it('counts moves as the turns log does', () => {
    expect([0, 1, 2, 3].map(ply => moveOf(h, ply))).toEqual([1, 1, 2, 2]);
    // Black starts, so his turn alone is move 1, and White answers on move 2.
    const dark = new Game('RNBQKBNR', PLAIN); dark.load(dark.context.fromFen('r5k1/5p1p/6p1/7N/8/8/5PPP/6K1 b - - 0 1'));
    for (const lan of ['g6-g5', 'Nh5-f4']) dark.play(move(dark, lan));
    expect([0, 1].map(ply => moveOf(dark.history, ply))).toEqual([1, 2]);
  });

  it('allowed mate (proven)', () => {
    expect(say(report(point(grade(game, 2, { mateKind: 'allowedMate' }), 'allowedMate', 'Proven'))))
      .toBe('What if? Move 2: Your Pawn moves from h2 to h3. Bot then had a checkmate that you could not stop. Better: Your Pawn moves from g2 to g3.');
  });
  it('missed mate (proven)', () => {
    expect(say(report(point(grade(game, 0, { mateKind: 'missedMate' }), 'missedMate', 'Proven'))))
      .toBe('What if? Move 1: you had a checkmate that Bot could not stop. Better: Your Pawn moves from g2 to g3.');
  });
  it('stalemate from a won game', () => {
    expect(say(report(point(grade(game, 0, { stalemateBlunder: true }), 'stalemateBlunder', 'Proven'))))
      .toBe('What if? Move 1: Your Knight moves from h5 to f4. That gave a draw in a match that you were winning. Better: Your Pawn moves from g2 to g3.');
  });
  it('single turning point, clear', () => {
    expect(say(report(point(grade(game, 0), 'blunder', 'Clear'))))
      .toBe('What if? Move 1 turned the match: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
  });
  it('single turning point, likely', () => {
    expect(say(report(point(grade(game, 2), 'blunder', 'Likely'))))
      .toBe('What if? Move 2 probably turned the match: Your Pawn moves from h2 to h3. Better: Your Pawn moves from g2 to g3.');
  });
  it('a mate that is not proven reads as a turning point', () => {
    expect(say(report(point(grade(game, 2, { mateKind: 'allowedMate' }), 'allowedMate', 'Likely'))))
      .toBe('What if? Move 2 probably turned the match: Your Pawn moves from h2 to h3. Better: Your Pawn moves from g2 to g3.');
  });
  it('turning stretch', () => {
    const stretch = (plies: number[], confidence: 'Clear' | 'Likely' = 'Clear'): CoachVerdict => ({ kind: 'turningStretch', confidence, startMove: 1, endMove: 2, plies, grades: [], worstGrade: grade(game, 0),
      stretchWinDrop: 0.3, netWinDrop: 0.3, totalCpLoss: 300, headline: 'x', detail: 'x', timeline: [], decidedMates: [] });
    expect(say(report(stretch([0, 2])))).toBe('What if? Moves 1 to 2 slowly turned the match.');
    // Several steps of one turn are one round.
    expect(say(report(stretch([2, 2])))).toBe('What if? Move 2 slowly turned the match.');
    // A stretch that no grade confirms reads as a Likely turning point does.
    expect(say(report(stretch([0, 2], 'Likely')))).toBe('What if? Moves 1 to 2 probably turned the match.');
    expect(say(report(stretch([2, 2], 'Likely')))).toBe('What if? Move 2 probably turned the match.');
    // A won or drawn game did not turn against the player.
    expect(whatIfLine(report(stretch([0, 2])), h, false, 'win')).toBeNull();
    expect(whatIfLine(report(stretch([0, 2])), h, false, 'draw')).toBeNull();    // An incomplete report shows no stretch: its rounds change with the turns graded.
    expect(whatIfLine(report(stretch([0, 2]), true), h)).toBe('What if? Moves 1 to 2 slowly turned the match.');
    expect(whatIfLine(report(stretch([0, 2]), false), h)).toBeNull();
  });
  it('an incomplete report keeps only the facts about one move', () => {
    const blunder = point(grade(game, 0), 'blunder', 'Clear');
    expect(whatIfLine(report(blunder, true), h)).toBe('What if? Move 1 turned the match: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
    expect(whatIfLine(report(blunder, false), h)).toBeNull();
    expect(whatIfLine(report(point(grade(game, 2, { mateKind: 'allowedMate' }), 'allowedMate', 'Proven'), false), h))
      .toBe('What if? Move 2: Your Pawn moves from h2 to h3. Bot then had a checkmate that you could not stop. Better: Your Pawn moves from g2 to g3.');
  });
  it('clean and complete', () => {
    expect(say(report(clean('Clear')))).toBe('What if? No single move turned the match.');
  });
  it('a turning point on a won or drawn game gives no line', () => {
    const blunder = report(point(grade(game, 0), 'blunder', 'Clear'));
    expect(whatIfLine(blunder, h, false, 'win')).toBeNull();
    expect(whatIfLine(blunder, h, false, 'draw')).toBeNull();
    expect(whatIfLine(blunder, h, false, 'loss')).toBe('What if? Move 1 turned the match: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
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
    expect(line).toMatch(/^What if\? Move 1 turned the match: Your Pawn captures the Knight on b8 and ends on b8 and becomes an? \w+\.$/);
    expect(line.length - 'What if? Move 1 turned the match: '.length).toBeLessThanOrEqual(WHAT_IF_PAIR_CHARS);
    const pass = { ...h[0], move: { ...h[0].move, pass: true } };
    expect(whatIfLine(report(point(grade(game, 0), 'blunder', 'Clear')), [pass, ...h.slice(1)])).toBe('What if? Move 1 turned the match. Better: Your Pawn moves from g2 to g3.');
    expect(say(report(point({ ...grade(game, 0), bestMove: null }, 'blunder', 'Clear')))).toBe('What if? Move 1 turned the match: Your Knight moves from h5 to f4.');
  });
  it('a missed mate keeps a short better step after a long played step it does not show', () => {
    const promo = new Game('RNBQKBNR', PLAIN); promo.load(promo.context.fromFen('rn4k1/P7/8/8/8/8/8/6K1 w - - 0 1'));
    const first = promo.legal.find(m => m.to === parseSq('b8') && m.promo != null)!;
    const short = promo.legal.find(m => promo.context.toLan(promo.pos, m) === 'Kg1-f2')!;
    promo.play(first);
    const missed = { ...grade(promo, 0, { mateKind: 'missedMate' }), lan: promo.history[0].lan, bestMove: short };
    const line = whatIfLine(report(point(missed, 'missedMate', 'Proven')), promo.history)!;
    houseWords(line);
    expect(line).toBe('What if? Move 1: you had a checkmate that Bot could not stop. Better: Your King moves from g1 to f2.');
  });
});

describe('the coach host', () => {
  it('loads the coach once, holds and releases it idempotently, and stops for good', async () => {
    const seam = { hold: vi.fn(), onMoveCommitted: vi.fn(), onPlayerInteract: vi.fn(), reveal: vi.fn(() => report(clean('Clear'))), dispose: vi.fn() };
    let resolve!: (value: unknown) => void;
    const loaded = new Promise(r => { resolve = r; });
    const game = played();
    const host = createCoachHost(game, 0, { think: vi.fn() }, () => loaded.then(() => ({
      warmCoachSearch: vi.fn(), coachConfirmDepth: () => 4, createBrowserCoachSeam: () => seam, createEngineCoachRunner: vi.fn(() => ({ search: vi.fn() })),
    })) as never);
    host.hold(true); // Bot thinks before the coach module has loaded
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
    const host = createCoachHost(played(), 0, { think: vi.fn() }, async () => ({ warmCoachSearch: vi.fn(), coachConfirmDepth: () => 4, createBrowserCoachSeam: make, createEngineCoachRunner: vi.fn() }) as never);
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

const trapOf = (replyKind: TrapReply | null, more: Partial<TrapMeter> = {}): TrapMeter => ({
  shallowDepth: 3, deepDepth: 5, shallowWinDrop: 0.02, deepWinDrop: 0.4, meter: 0.38, tempting: true,
  reply: null, replyLan: null, replyKind, replySeen: false, ...more,
});

const TRAP_LINES: Record<'card' | 'kingPower' | 'newPiece' | 'capture' | 'quiet', string> = {
  card: 'It looked safe, but Bot had a card for it.',
  kingPower: 'It looked safe, but Bot had a power for it.',
  newPiece: 'It looked safe, but one of the new pieces could answer.',
  capture: 'It looked safe, but it allowed a capture.',
  quiet: 'It looked safe, but trouble came a few moves later.',
};

describe('the coach options of the page', () => {
  it('has time slices with no node cap, and a node cap for the reveal only', () => {
    expect('sliceNodeBudget' in COACH_OPTIONS).toBe(false);
    expect(COACH_OPTIONS.revealNodeBudget).toBe(25_000);
    expect(COACH_OPTIONS).toMatchObject({ sliceTimeMs: 60, maxRevealMs: 60 });
    expect(Object.isFrozen(COACH_OPTIONS)).toBe(true);
  });
});

describe('the trap clause', () => {
  it('has one line for each kind of reply', () => {
    for (const [kind, line] of Object.entries(TRAP_LINES)) {
      expect(trapClause(trapOf(kind as TrapReply))).toBe(line);
    }
  });
  it('is empty below the meter limit, when the move did not look safe, for a checkmate, and with no trap', () => {
    expect(trapClause(trapOf('capture', { meter: WHAT_IF_TRAP_METER }))).toBe(TRAP_LINES.capture);
    expect(trapClause(trapOf('capture', { meter: WHAT_IF_TRAP_METER - 0.001 }))).toBe('');
    expect(trapClause(trapOf('capture', { tempting: false }))).toBe('');
    expect(trapClause(trapOf('checkmate'))).toBe('');
    expect(trapClause(trapOf(null))).toBe('');
    expect(trapClause(null)).toBe('');
    expect(trapClause(undefined)).toBe('');
  });
});

describe('the trap clause with replySeen', () => {
  it('says the danger was a few moves deep when the short look named the same reply, for every reply kind but checkmate', () => {
    for (const kind of ['card', 'kingPower', 'newPiece', 'capture', 'quiet'] as const) {
      expect(trapClause(trapOf(kind, { replySeen: true }))).toBe(TRAP_LINES.quiet);
      expect(trapClause(trapOf(kind, { replySeen: false }))).toBe(TRAP_LINES[kind]);
    }
  });
  it('stays empty for a checkmate or no reply kind, with replySeen or not', () => {
    expect(trapClause(trapOf('checkmate', { replySeen: true }))).toBe('');
    expect(trapClause(trapOf(null, { replySeen: true }))).toBe('');
  });
  it('still needs the meter limit and a tempting move', () => {
    expect(trapClause(trapOf('capture', { replySeen: true, meter: WHAT_IF_TRAP_METER - 0.001 }))).toBe('');
    expect(trapClause(trapOf('capture', { replySeen: true, tempting: false }))).toBe('');
  });
});

describe('the What If line with a trap', () => {
  const game = played(), h = game.history;
  const clear = (ply: number, trap: TrapMeter | undefined, confidence: 'Clear' | 'Likely' = 'Clear') =>
    report(point(grade(game, ply, { trap }), 'blunder', confidence));

  it('puts the clause after the played step and before "Better:"', () => {
    for (const [kind, why] of Object.entries(TRAP_LINES)) {
      const line = whatIfLine(clear(0, trapOf(kind as TrapReply)), h)!;
      expect(line).toBe(`What if? Move 1 turned the match: Your Knight moves from h5 to f4. ${why} Better: Your Pawn moves from g2 to g3.`);
      expect(line).not.toMatch(/%|blunder|[a-h][1-8]-[a-h][1-8]/);
    }
    expect(whatIfLine(clear(2, trapOf('card'), 'Likely'), h))
      .toBe(`What if? Move 2 probably turned the match: Your Pawn moves from h2 to h3. ${TRAP_LINES.card} Better: Your Pawn moves from g2 to g3.`);
  });

  it('leaves the line as it was when the trap gives no clause', () => {
    const plain = whatIfLine(clear(0, undefined), h);
    expect(plain).toBe('What if? Move 1 turned the match: Your Knight moves from h5 to f4. Better: Your Pawn moves from g2 to g3.');
    expect(whatIfLine(clear(0, trapOf('capture', { meter: 0.1 })), h)).toBe(plain);
    expect(whatIfLine(clear(0, trapOf('capture', { tempting: false })), h)).toBe(plain);
    expect(whatIfLine(clear(0, trapOf('checkmate')), h)).toBe(plain);
  });

  it('leaves out "Better:" when the whole line passes WHAT_IF_TRAP_LINE_CHARS, and keeps the clause', () => {
    const promo = new Game('RNBQKBNR', PLAIN); promo.load(promo.context.fromFen('rn4k1/P7/8/8/8/8/8/6K1 w - - 0 1'));
    const [first, second] = promo.legal.filter(m => m.to === parseSq('b8') && m.promo != null);
    promo.play(first);
    const entry = promo.history[0];
    const playedText = sentence(entry.pos, entry.move, false, false), bestText = sentence(entry.pos, second, false, false);
    const long = { ...grade(promo, 0, { trap: trapOf('capture') }), lan: entry.lan, bestMove: second };
    const head = `What if? Move 1 turned the match: ${playedText} ${TRAP_LINES.capture}`;
    expect(`${head} Better: ${bestText}`.length).toBeGreaterThan(WHAT_IF_TRAP_LINE_CHARS);
    expect(whatIfLine(report(point(long, 'blunder', 'Clear')), promo.history)).toBe(head);
  });

  it('keeps "Better:" when the whole line, from "What if?" to the better step, fits in WHAT_IF_TRAP_LINE_CHARS', () => {
    expect(WHAT_IF_TRAP_LINE_CHARS).toBe(180);
    for (const kind of Object.keys(TRAP_LINES) as (keyof typeof TRAP_LINES)[]) {
      const line = whatIfLine(clear(0, trapOf(kind)), h)!;
      expect(line).toContain(' Better: ');
      expect(line.length).toBeLessThanOrEqual(WHAT_IF_TRAP_LINE_CHARS);
    }
  });

  it('a pass with a trap says less, as before', () => {
    const pass = { ...h[0], move: { ...h[0].move, pass: true } };
    expect(whatIfLine(clear(0, trapOf('capture')), [pass, ...h.slice(1)])).toBe('What if? Move 1 turned the match. Better: Your Pawn moves from g2 to g3.');
  });

  it('keeps the Proven mate lines, the stalemate line, and the rule for a won game', () => {
    const trap = trapOf('capture');
    for (const [tag, over, confidence] of [
      ['allowedMate', { mateKind: 'allowedMate' as const }, 'Proven'],
      ['missedMate', { mateKind: 'missedMate' as const }, 'Proven'],
      ['stalemateBlunder', { stalemateBlunder: true }, 'Proven'],
    ] as const) {
      const withTrap = whatIfLine(report(point(grade(game, 2, { ...over, trap }), tag, confidence)), h);
      const without = whatIfLine(report(point(grade(game, 2, over), tag, confidence)), h);
      expect(withTrap).toBe(without);
      expect(withTrap).not.toContain('It looked safe');
    }
    expect(whatIfLine(clear(0, trap), h, false, 'win')).toBeNull();
    expect(whatIfLine(report(point(grade(game, 0, { trap }), 'blunder', 'Clear'), false), h)).toBeNull();
  });
});

describe('plainBotScore', () => {
  const result = (more: Partial<Pick<SearchResult, 'score' | 'depth' | 'incomplete' | 'shortlist'>> = {}) =>
    ({ score: 55, depth: 3, ...more }) as Pick<SearchResult, 'score' | 'depth' | 'incomplete' | 'shortlist'>;
  const withShortlist = (principalScore: number | null) => ({ principalScore } as unknown as SearchResult['shortlist']);
  const candidates = (king?: CandidateRequest['king']): CandidateRequest => ({ k: 3, margin: 20, skill: 'club', seed: 1, ...(king ? { king } : {}) });

  it('takes the score of a plain search', () => {
    expect(plainBotScore({}, result())).toBe(55);
    expect(plainBotScore({}, result({ score: -240 }))).toBe(-240);
  });
  it('gives null for an incomplete result, for no depth, and for a score that is not a number', () => {
    expect(plainBotScore({}, result({ incomplete: true }))).toBeNull();
    expect(plainBotScore({}, result({ depth: 0 }))).toBeNull();
    expect(plainBotScore({}, result({ score: Number.NaN }))).toBeNull();
    expect(plainBotScore({}, result({ score: Infinity }))).toBeNull();
  });
  it('gives null for a king hunt, for rootMoves and for powerPlies', () => {
    expect(plainBotScore({ finish: true }, result())).toBeNull();
    expect(plainBotScore({ rootMoves: [] }, result())).toBeNull();
    expect(plainBotScore({ powerPlies: 0 }, result())).toBeNull();
    expect(plainBotScore({ powerPlies: 2 }, result())).toBeNull();
  });
  it('takes the principal score of the shortlist when candidates are set', () => {
    expect(plainBotScore({ candidates: candidates() }, result({ score: 10, shortlist: withShortlist(61) }))).toBe(61);
    expect(plainBotScore({ candidates: candidates() }, result({ score: 10 }))).toBeNull();
    expect(plainBotScore({ candidates: candidates() }, result({ score: 10, shortlist: withShortlist(null) }))).toBeNull();
  });
  it('gives null for a King persona whose hold multipliers differ from 1, and keeps the others', () => {
    for (const king of ['Flame', 'Frost', 'Stratus'] as const) {
      expect(plainBotScore({ candidates: candidates(king) }, result({ shortlist: withShortlist(61) }))).toBeNull();
    }
    for (const king of ['Spirit', 'Shadow', 'Mud'] as const) {
      expect(plainBotScore({ candidates: candidates(king) }, result({ shortlist: withShortlist(61) }))).toBe(61);
    }
  });
});

describe('the coach host and Bot thoughts', () => {
  async function started() {
    const seam = { hold: vi.fn(), onMoveCommitted: vi.fn(), onPlayerInteract: vi.fn(), onBotThink: vi.fn(), reveal: vi.fn(), dispose: vi.fn() };
    const createSeam = vi.fn(() => seam);
    const createRunner = vi.fn((..._args: unknown[]) => ({ search: vi.fn() }));
    const confirmDepth = vi.fn(() => 7);
    const game = played();
    const host = createCoachHost(game, 0, { think: vi.fn() }, async () => ({
      warmCoachSearch: vi.fn(), coachConfirmDepth: confirmDepth, createBrowserCoachSeam: createSeam,
      createEngineCoachRunner: createRunner,
    }) as never);
    await new Promise(r => setTimeout(r, 0));
    return { host, seam, createSeam, createRunner, confirmDepth, game };
  }
  const result = (more: Partial<SearchResult>) => ({ move: null, score: 0, depth: 2, nodes: 1, ...more }) as SearchResult;

  it('gives the seam the confirm depth of coachConfirmDepth and the options of the page', async () => {
    const { host, createSeam, confirmDepth, game } = await started();
    expect(confirmDepth).toHaveBeenCalledWith(game.rules);
    expect(createSeam).toHaveBeenCalledTimes(1);
    const options = (createSeam.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(options).toMatchObject({ confirmDepth: 7, sliceTimeMs: 60, revealNodeBudget: 25_000, maxRevealMs: 60 });
    expect(options).not.toHaveProperty('sliceNodeBudget');
    host.stop();
  });

  it('sets the longest overlap of a coach slice to 250 ms', () => {
    expect(COACH_MAX_OVERLAP_MS).toBe(250);
  });

  it('builds the runner with keepWorker and the overlap limit', async () => {
    const { host, createRunner } = await started();
    expect(createRunner).toHaveBeenCalledTimes(1);
    expect(createRunner.mock.calls[0][2]).toEqual({ keepWorker: true, maxOverlapMs: 250 });
    host.stop();
  });

  it('passes a plain result to the seam with the principal move', async () => {
    const { host, seam, game } = await started();
    const pos = game.pos, first = game.history[0].move, second = game.history[1].move;
    host.botThought(pos, {} as SearchOptions, result({ move: first, score: 55, depth: 2 }));
    expect(seam.onBotThink).toHaveBeenLastCalledWith(game, pos, expect.objectContaining({ score: 55, depth: 2, move: first }));
    // With candidates, the feel choice can differ: the best move and its score go to the coach.
    const options = { candidates: { k: 3, margin: 20, skill: 'club', seed: 1 } } as SearchOptions;
    host.botThought(pos, options, result({ move: first, score: 20, depth: 3, shortlist: { principalMove: second, principalScore: 61 } as unknown as SearchResult['shortlist'] }));
    expect(seam.onBotThink).toHaveBeenLastCalledWith(game, pos, expect.objectContaining({ score: 61, depth: 3, move: second }));
    expect(seam.onBotThink).toHaveBeenCalledTimes(2);
    host.stop();
  });

  it('does nothing for a refused result', async () => {
    const { host, seam, game } = await started();
    const pos = game.pos, move = game.history[0].move;
    host.botThought(pos, {} as SearchOptions, result({ move, incomplete: true }));
    host.botThought(pos, { rootMoves: [move] } as SearchOptions, result({ move }));
    host.botThought(pos, { powerPlies: 2 } as SearchOptions, result({ move }));
    host.botThought(pos, { candidates: { k: 3, margin: 20, skill: 'club', seed: 1, king: 'Flame' } } as SearchOptions,
      result({ move, shortlist: { principalMove: move, principalScore: 61 } as unknown as SearchResult['shortlist'] }));
    expect(seam.onBotThink).not.toHaveBeenCalled();
    host.stop();
  });

  it('does nothing before the coach module has loaded, and after stop', async () => {
    const game = played();
    const never = new Promise<never>(() => {});
    const early = createCoachHost(game, 0, { think: vi.fn() }, () => never);
    expect(() => early.botThought(game.pos, {} as SearchOptions, result({ move: game.history[0].move }))).not.toThrow();
    early.stop();
    const { host, seam } = await started();
    host.stop();
    host.botThought(game.pos, {} as SearchOptions, result({ move: game.history[0].move }));
    expect(seam.onBotThink).not.toHaveBeenCalled();
  });
});
