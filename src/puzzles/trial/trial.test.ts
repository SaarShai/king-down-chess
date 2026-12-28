import { describe, expect, it } from 'vitest';
import { wrongReason } from '../../interface/daily-puzzles/missed-mate';
import { judgeTurn, puzzleGame } from '../play';
import { placeGuard, TRIALS, trialGame } from './boards';
import { TRIAL_PACK } from './pack';
import type { TacticPuzzle } from '../types';

/** Every turn that solves the puzzle, by a full search of one turn. */
function wins(p: TacticPuzzle, lans: string[] = []): string[] {
  const game = puzzleGame(p), side = game.pos.turn;
  if (lans.length) game.playLan(lans);
  if (lans.length && (game.pos.turn !== side || game.status !== 'playing')) return judgeTurn(p, game).kind === 'solved' ? [lans.join(' ')] : [];
  return [...new Set(game.legal.flatMap(m => wins(p, [...lans, game.context.toLan(game.pos, m)])))];
}
const right: Record<string, string> = { 'guard-one': 'c3', 'guard-two': 'e2', 'guard-three': 'f5', 'tear-one': 'control', 'tear-two': 'strike', 'tear-three': 'hop', 'king-one': 'shadow', 'king-two': 'spirit', 'king-three': 'sky' };

describe.each(Object.entries(TRIALS))('trial %s', (id, trial) => {
  it('keeps the launch reach on every trial board and king choice', () => {
    expect(trialGame(trial).rules.deathTouchReach).toBe(true);
    if (trial.kind === 'king') for (const king of trial.kings) {
      expect(trialGame(trial, king).rules.deathTouchReach).toBe(true);
    }
  });

  it('has one right choice', () => {
    if (trial.kind === 'guard') {
      const game = trialGame(trial), safe = [...Array(64).keys()].filter(square => placeGuard(game, square)?.mates.length === 0);
      expect(safe).toEqual(['abcdefgh'.indexOf(right[id][0]) + 8 * (+right[id][1] - 1)]);
      return;
    }
    if (trial.kind === 'king') expect(trialGame(trial).status).toBe('checkmate');
    const all = TRIAL_PACK.filter(p => p.id.startsWith(`${id}-`));
    for (const p of all) {
      expect(p.fen).toBe(trial.fen);
      expect(wins(p)).toEqual(p.id === `${id}-${right[id]}` ? p.solutionLans : []);
    }
    // A king that is still in checkmate gets no turn, so it has no puzzle.
    const dead = trial.kind === 'king' ? trial.kings.filter(k => trialGame(trial, k).status === 'checkmate').length : 0;
    expect(all.length + dead).toBe(3);
  });
});

// The game draws `<category>-w` beside the task, so another word leaves a hole in the paper.
it('each turn after a choice has a picture', () => {
  expect(TRIAL_PACK.filter(p => !['beast', 'ogre', 'king'].includes(p.category)).map(p => p.id)).toEqual([]);
});

it('the line names the card that saves the Bot', () => {
  const say = (id: string, lan: string) => { const game = puzzleGame(TRIAL_PACK.find(p => p.id === id)!); expect(game.playLan([lan])).toBe(1); return wrongReason(game, 'mate-in-1', 1); };
  expect(say('tear-one-flight', 'Qg2-g8')).toBe('Salvation saves them: a Knight returns on c8.');
  expect(say('tear-two-hop', 'Rg7-g8')).toBe('Control saves them: their Archer captures on g8.');
});
