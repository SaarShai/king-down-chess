import { describe, expect, it } from 'vitest';
import { N, Q } from '../rules/engine';
import { buildBattleGame } from './encounters';
import { MAX_HEARTS, applyDraft, battleOutcome, createDailyRun, createPracticeRun, pickStarter, recordProgress, resolveBattle, restoreBattleGame, startBattle, starPieceOf, startersOf, toShareSummary } from './run';
import { emptyStats } from './store';
import type { GauntletRunState } from './types';

const winAll = (s: GauntletRunState): GauntletRunState => {
  while (s.status === 'playing' || s.status === 'drafting') {
    s = s.status === 'playing' ? resolveBattle(s, 'win', 20, 3) : applyDraft(s, s.pendingDraft![0].id);
  }
  return s;
};

/** Play long-algebraic moves on a game, by their text. */
const play = (game: ReturnType<typeof buildBattleGame>['game'], lans: readonly string[]): void => {
  for (const lan of lans) {
    const m = game.legal.find(x => game.context.toLan(game.pos, x) === lan);
    if (!m) throw new Error(`no move ${lan}`);
    game.play(m);
  }
};

describe('gauntlet run', () => {
  it('creates a Daily run: the same day gives the same run, at 2 hearts, selecting', () => {
    const a = createDailyRun('2026-11-29');
    expect(a).toEqual(createDailyRun('2026-11-29'));
    expect(a).toMatchObject({ version: 1, id: 'daily-2026-11-29', mode: 'daily', dateKey: '2026-11-29', dailyNumber: 1, battleIndex: 0, hearts: 2, maxHearts: 2, status: 'selecting', pendingDraft: null, activeStartFen: null });
    expect(MAX_HEARTS).toBe(2);
    expect(a.outcomes).toEqual(['locked', 'locked', 'locked', 'locked', 'locked']);
    expect(startersOf(a)).toHaveLength(1);
    const ladders = new Set(Array.from({ length: 30 }, (_, d) => createDailyRun(`2026-12-${String(d + 1).padStart(2, '0')}`).battles.map(b => b.archetype).join()));
    expect(ladders.size).toBeGreaterThan(5);
    expect(() => createDailyRun('2026-02-30')).toThrow();
    expect(() => createPracticeRun('bad seed!')).toThrow();
    const p = createPracticeRun('abc');
    expect(p).toMatchObject({ id: 'practice-abc', mode: 'practice', dateKey: null, dailyNumber: null, seed: 'abc' });
    expect(startersOf(p)).toHaveLength(3);
  });

  it('picks a starter and starts battle 1', () => {
    const p = createPracticeRun('abc'), starters = startersOf(p);
    const s = pickStarter(p, 2);
    expect(s.status).toBe('playing');
    expect(s.playerBack).toBe(starters[2].back);
    expect(s.playerKing).toEqual(starters[2].king);
    expect(s.playerHand).toEqual(starters[2].hand);
    expect(s.outcomes[0]).toBe('current');
    expect(s.activeStartFen).toBe(buildBattleGame(s).startFen);
    expect(pickStarter(p, 3)).toBe(p);
    expect(pickStarter(s, 0)).toBe(s);
    expect(p.status).toBe('selecting'); // the input does not change
  });

  it('wins battles 1-4 into a draft, then the next battle; battle 5 wins the run', () => {
    let s = pickStarter(createDailyRun('2026-12-01'), 0);
    s = recordProgress(s, ['e2-e4'], ['d2-d4']);
    expect(s.activeMoves).toEqual(['e2-e4']);
    for (let i = 0; i < 4; i++) {
      s = resolveBattle(s, 'win', 10 + i, 2);
      expect(s.status).toBe('drafting');
      expect(s.outcomes[i]).toBe('won-clean');
      expect(s.pendingDraft).toHaveLength(3);
      expect(s.activeStartFen).toBeNull();
      expect(s.activeMoves).toEqual([]);
      expect(applyDraft(s, 'no-such-option')).toBe(s);
      expect(resolveBattle(s, 'win')).toBe(s);
      const pick = s.pendingDraft![1];
      s = applyDraft(s, pick.id);
      expect(s.battleIndex).toBe(i + 1);
      expect(s.status).toBe('playing');
      expect(s.pendingDraft).toBeNull();
      expect(s.outcomes[i + 1]).toBe('current');
      expect(s.activeStartFen).toBe(buildBattleGame(s).startFen);
    }
    s = resolveBattle(s, 'win', 50, 9);
    expect(s.status).toBe('won');
    expect(s.outcomes).toEqual(['won-clean', 'won-clean', 'won-clean', 'won-clean', 'won-clean']);
    expect(s.battleTurns).toEqual([10, 11, 12, 13, 50]);
    expect(s.totalTurns).toBe(96);
    expect(s.totalCaptures).toBe(17);
    expect(s.pendingDraft).toBeNull();
    expect(applyDraft(s, 'x')).toBe(s);
    expect(startBattle(s)).toBe(s);
  });

  it('spends a heart on a loss or a draw, starts the battle again, and marks the retry win', () => {
    let s = pickStarter(createPracticeRun('hearts'), 0);
    s = resolveBattle(s, 'win', 5);
    s = applyDraft(s, s.pendingDraft![0].id);
    s = recordProgress(s, ['e2-e4', 'e7-e5'], []);
    const fen = s.activeStartFen;
    s = resolveBattle(s, 'draw', 30, 4);
    expect(s).toMatchObject({ status: 'playing', hearts: 1, battleIndex: 1, activeStartFen: fen, activeMoves: [], activeStaged: [] });
    expect(s.outcomes[1]).toBe('current');
    s = resolveBattle(s, 'win', 12, 1);
    expect(s.outcomes.slice(0, 2)).toEqual(['won-clean', 'won-retry']);
    expect(s.battleTurns[1]).toBe(42);
    s = applyDraft(s, s.pendingDraft![2].id);
    // The next win after a retry win is clean again.
    s = resolveBattle(s, 'win', 1);
    expect(s.outcomes[2]).toBe('won-clean');
    s = applyDraft(s, s.pendingDraft![0].id);
    s = resolveBattle(s, 'loss', 7, 0);
    expect(s).toMatchObject({ status: 'lost', hearts: 0, battleIndex: 3, activeStartFen: null, pendingDraft: null });
    expect(s.outcomes).toEqual(['won-clean', 'won-retry', 'won-clean', 'lost', 'locked']);
    expect(resolveBattle(s, 'win')).toBe(s);
  });

  it('ends at once on the first loss with 1 heart (Ironman)', () => {
    const s = { ...pickStarter(createPracticeRun('iron'), 0), hearts: 1, maxHearts: 1 };
    expect(resolveBattle(s, 'loss')).toMatchObject({ status: 'lost', hearts: 0 });
  });

  it('makes the share summary of a finished run, with the Daily streak', () => {
    const won = winAll(pickStarter(createDailyRun('2026-11-29'), 0));
    const sum = toShareSummary(won, emptyStats());
    expect(sum).toMatchObject({ mode: 'daily', dateKey: '2026-11-29', dailyNumber: 1, status: 'won', battlesCleared: 5, totalBattles: 5, heartsLeft: 2, maxHearts: 2, totalTurns: 100, streak: 1 });
    expect(sum.outcomes).toEqual(won.outcomes);
    expect(sum.playerBack).toBe(won.playerBack);
    const lost = resolveBattle(resolveBattle(pickStarter(createPracticeRun('x'), 0), 'loss'), 'loss');
    expect(toShareSummary(lost, null)).toMatchObject({ mode: 'practice', status: 'lost', battlesCleared: 0, heartsLeft: 0, streak: 0, seed: 'x' });
    expect(() => toShareSummary(pickStarter(createPracticeRun('x'), 0), null)).toThrow(/not finished/);
    expect(starPieceOf('RNBQKBNR')).toBe(Q);
    expect(starPieceOf('RNBQKBSR')).toBe(11);
    expect(starPieceOf('RNNRKNNR')).toBe(4);
    expect(starPieceOf('NNNNKNNN')).toBe(N);
  });

  it('reads the outcome of a battle game for the player (side 0)', () => {
    expect(battleOutcome({ status: 'playing', pos: { turn: 1 } } as never)).toBeNull();
    expect(battleOutcome({ status: 'checkmate', pos: { turn: 1 } } as never)).toBe('win');
    expect(battleOutcome({ status: 'checkmate', pos: { turn: 0 } } as never)).toBe('loss');
    for (const status of ['stalemate', 'draw50', 'drawRepetition', 'drawMaterial']) expect(battleOutcome({ status, pos: { turn: 0 } } as never)).toBe('draw');
  });

  it('restores a battle after a reload: the same history, repetition counts and legal staged moves', () => {
    let s = startBattle({ ...createPracticeRun('reload'), playerBack: 'RNBQKBNR' });
    const live = buildBattleGame(s).game;
    const shuffle = ['Nb1-c3', 'Nb8-c6', 'Nc3-b1', 'Nc6-b8'];
    play(live, shuffle); // the start position now has 2 counts
    s = recordProgress(s, live.history.map(h => h.lan), ['e2-e4', 'Ng1-f3']);
    const back = restoreBattleGame(s)!;
    expect(back).not.toBeNull();
    expect(back.complete).toBe(true);
    expect(back.replayed).toBe(4);
    expect(back.staged).toEqual(['e2-e4', 'Ng1-f3']);
    expect(back.game.history.map(h => h.lan)).toEqual(live.history.map(h => h.lan));
    expect(back.game.context.positionKey(back.game.pos)).toBe(live.context.positionKey(live.pos));
    expect(back.game.history.map(h => h.pos.board.join())).toEqual(live.history.map(h => h.pos.board.join()));
    // One more shuffle reaches the third count in both games: the repetition counts came back.
    play(live, shuffle);
    play(back.game, shuffle);
    expect(live.status).toBe('drawRepetition');
    expect(back.game.status).toBe('drawRepetition');
    // A staged move that is not legal now is dropped, and so is a broken replay's staged input.
    expect(restoreBattleGame(recordProgress(s, s.activeMoves, ['e2-e5']))!.staged).toEqual([]);
    const broken = restoreBattleGame(recordProgress(s, ['Nb1-c3', 'Zz9-z9', 'Nb8-c6'], ['e2-e4']))!;
    expect(broken).toMatchObject({ replayed: 1, complete: false, staged: [] });
    expect(back.outcome).toBeNull();
    // Saved moves that end the battle (a reload during the result animation) give its outcome.
    const drawn = restoreBattleGame(recordProgress(s, [...s.activeMoves, ...shuffle]))!;
    expect(drawn.game.status).toBe('drawRepetition');
    expect(drawn.outcome).toBe('draw');
    expect(restoreBattleGame(recordProgress(s, ['Nb1-c3', 'Zz9-z9']))!.outcome).toBeNull();
    expect(restoreBattleGame({ ...s, status: 'drafting' })).toBeNull();
    expect(restoreBattleGame({ ...s, activeStartFen: 'not a fen' })).toBeNull();
  });
});
