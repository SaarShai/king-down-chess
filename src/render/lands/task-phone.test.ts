import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import * as dots from '../../interface/play/page/dots';
import { open, widthOf } from '../../interface/play/page/letters';
import { readTask } from '../../interface/play/task';
import { lessonLine, lessonWords } from '../../interface/lesson-words';
import { SealRound } from '../../interface/play/seals';
import { pieces } from '../../interface/play/texts';
import { CAMPAIGN } from '../../puzzles/campaign';
import { setPuzzles } from '../../puzzles/daily';
import { DAILY_SETS } from '../../puzzles/daily-sets';
import { TASK_PLACES, taskPictures, taskRows } from './task-phone';

beforeAll(() => open(dots));

it('cuts no word off on the tall scroll of a phone', () => {
  const fits = (goal: string, line: string, told = '') => taskRows({ goal, line, told }).forEach(({ text, y, size }, i, rows) => {
    expect(widthOf(text, size, 'bold'), text).toBeLessThanOrEqual(412); expect(y, text).toBeGreaterThanOrEqual(985); expect(y, text).toBeLessThanOrEqual(1092);
    if (i) expect(y - rows[i - 1].y, text).toBeGreaterThanOrEqual(size - 1);
  });
  for (const { puzzle, goal, cheer } of CAMPAIGN) {
    fits(lessonWords.solved, cheer);
    // The tall scroll appears on both sides of the 375 px copy breakpoint.
    for (const narrow of [true, false]) {
      const task = readTask(lessonLine(puzzle.id, goal, narrow));
      fits(task.goal, 'You play White here.|' + task.line);
    }
  }
  for (const index of [0, 1, 2]) {
    const round = new SealRound(index);
    fits(round.seal.goal, round.instruction);
  }
  fits('Checkmate in 1', lessonWords.reply);
  for (const { short } of Object.values(pieces)) fits('Checkmate in 2', '', short);
  DAILY_SETS.forEach((_, n) => setPuzzles(n + 1).forEach(puzzle => { fits(readTask(puzzle.prompt).goal, 'You play Black here.'); fits('Checkmate', puzzle.explanation); }));
});

it('gives your side and what to do a row each', () => {
  expect(taskRows({ goal: 'Trap the King', line: 'You play Black here.|Checkmate in 2 turns.', told: '' }).map(({ text, y }) => [text, y])).toEqual([['Trap the King', 1008], ['You play Black here.', 1042], ['Checkmate in 2 turns.', 1071]]);
  expect(taskRows({ goal: 'Trap the King', line: 'Not this move.', told: '' }).map(({ text, y }) => [text, y])).toEqual([['Trap the King', 1008], ['Not this move.', 1052]]);
});

it('keeps the painted Daily goal on the same row through a wrong move and the solution', () => {
  for (const line of ['You play Black', 'Not this move.', 'You play Black', 'Checkmate']) {
    const rows = taskRows({ goal: 'Checkmate in 1', line, told: '' });
    expect(rows.filter(row => row.goal)).toMatchObject([{ text: 'Checkmate in 1', y: 1008 }]);
  }
});

it('gives a finger 44 pixels on every button', () => {
  for (const name of ['next', 'menu', 'foe', 'power', 'again'] as const) { const [, , w, h] = TASK_PLACES[name]; expect(Math.min(w, h) * 2 / 3, name).toBeGreaterThanOrEqual(43.9); }
});

it('has its pictures', () => {
  for (const daily of [true, false]) for (const path of taskPictures(daily)) expect(existsSync(fileURLToPath(new URL(`../../../public${path}`, import.meta.url))), path).toBe(true);
});
