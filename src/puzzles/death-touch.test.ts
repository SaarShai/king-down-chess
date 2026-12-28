import { expect, it } from 'vitest';
import { GameRules } from '../game-rules';
import { POWERS_BALANCED } from '../rules/rules';
import { SEASON_1 } from './season-1';
import { TEACHING_PACK } from './teaching-pack';

it('teaches a single adjacent capture that only the Shadow King can make', () => {
  const lesson = TEACHING_PACK.find(p => p.rules.kings?.[0]?.power === 'DeathTouch')!, rules = { ...POWERS_BALANCED, ...lesson.rules };
  for (const power of [true, false]) {
    const context = new GameRules(power ? rules : { ...rules, kings: [null, null] });
    const start = context.fromFen(lesson.fen);
    expect(context.status(start)).toBe('playing');
    const moves = context.legalMoves(start);
    const mates = moves.filter(m => context.status(context.makeMove(start, m)) === 'checkmate');
    expect(mates.map(m => context.toLan(start, m))).toEqual(power ? lesson.solutionLans : []);
    expect(moves.map(m => context.toLan(start, m))).toContain('Kf7-f6');
  }
});

it('preserves the published Daily solutions and traps when new matches use adjacent captures', () => {
  const puzzles = SEASON_1.filter(p => p.rules.kings?.some(k => k?.power === 'DeathTouch'));
  expect(puzzles).toHaveLength(11);
  for (const p of puzzles) {
    const context = new GameRules({ ...POWERS_BALANCED, ...p.rules });
    expect(context.rules.deathTouchReach).toBe(true);
    const start = context.fromFen(p.fen);
    const play = (line: readonly string[]) => line.reduce((pos, lan) => {
      const move = context.legalMoves(pos).find(m => context.toLan(pos, m) === lan);
      expect(move, p.id + ' ' + lan).toBeDefined();
      return context.makeMove(pos, move!);
    }, start);
    const end = play(p.solutionLans);
    expect(context.status(end), p.id).toBe('checkmate');
    expect(context.positionKey(end), p.id).toBe(p.endKey);
    play([p.trap!.lan, ...p.trap!.reply ? [p.trap!.reply] : []]);
  }
});
