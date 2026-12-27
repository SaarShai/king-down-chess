import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Game } from '../../game';
import { POWERS_BALANCED } from '../../rules/rules';
import { recording, stopText } from './match-replay';

it('uses the exact position at every stop, including both steps of a free power, without changing the game', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }] });
  game.playLan(['e2-e4', 'd7-d5', 'e4xd5']);
  game.play(game.legal.find(move => move.power === 'freeze')!);
  game.play(game.legal.find(move => !move.pass)!);
  const history = structuredClone(game.history), saved = game.pos;
  const replay = recording(game);
  expect(replay.length).toBe(5);
  expect(replay.ending).toBe(2);
  for (const step of [1,0,2,5,4,3,0,5]) {
    expect(replay.frame(step).position).toBe(game.positionAfter(step));
    expect(replay.frame(step).action?.move).toEqual(history[step - 1]?.move);
  }
  expect(replay.frame(-1).step).toBe(0);
  expect(replay.frame(20).step).toBe(5);
  expect(game.history).toEqual(history);
  expect(game.pos).toBe(saved);
});

it('keeps the starting position available for an empty record', () => {
  const game = new Game('RNBQKBNR');
  const replay = recording(game);
  expect(replay.length).toBe(0);
  expect(replay.frame(0)).toEqual({ action: null, step: 0, position: game.pos });
});

it('links each line to its position after the step, including a free action in the same turn', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }] });
  game.playLan(['e2-e4']);
  game.play(game.legal.find(move => move.power === 'freeze')!);
  game.play(game.legal.find(move => !move.pass)!);
  const replay = recording(game);
  const say = (_pos: typeof game.pos, move: typeof game.history[number]['move']) => move.power ? 'Freeze' : 'Move';
  expect([0, 1, 2, 3].map(i => stopText(replay.frame(i), say))).toEqual(['Starting position', 'Move', 'Freeze', 'Move']);
  expect(stopText(replay.frame(3), () => '')).toBe('End of turn');
  expect(replay.frame(2).position).toBe(game.history[2].pos);

});

it('the result keeps its row at every step of the review, and is heard only at the end', () => {
  const source = readFileSync('src/interface/play/match-replay.ts', 'utf8');
  expect(source).toContain('caption.replaceChildren(words, verdict);');
  expect(source).toContain("if (!over) verdict.dataset.later = '';");
  expect(source).toContain("${words}${over ? ` ${cost || o.verdict}` : ''}`");
  expect(readFileSync('src/interface/play/table-result.css', 'utf8')).toMatch(/\.match-verdict\[data-later\] \{ visibility: hidden; \}/);
});

it('the review names a new run from the first move, and the open list names the way back to the board', () => {
  const source = readFileSync('src/interface/play/match-replay.ts', 'utf8');
  expect(source).toContain("running ? 'Pause' : index === length ? 'Play from start' : 'Play'");
  expect(source).toContain("open ? 'Back to review' : 'Moves'");
});
