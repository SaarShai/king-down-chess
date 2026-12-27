import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DAILY_SETS, LAUNCH_SETS } from '../../puzzles/daily-sets';
import { NEW_PACK } from '../../puzzles/new-pack';
import { DAILY_NEW, SEASON_1, seasonPuzzle } from '../../puzzles/season-1';
import { goalPicture, sealPictures } from './goal-picture';

const name = (picture: string) => picture.split('/').at(-1)!.replace('.webp', '');
const puzzle = (id: string) => seasonPuzzle(id)!;

describe('the pictures of a Daily puzzle', () => {
  it('shows their King beside a checkmate or a draw, and the queen that a Beast can capture', () => {
    expect(name(goalPicture(puzzle('an-open-landing')))).toBe('king-shadow-b');
    expect(name(goalPicture(puzzle('last-witness')))).toBe('king-shadow-b');
    expect(name(goalPicture(puzzle('table-manners')))).toBe('queen-b');
    expect(name(goalPicture(puzzle('the-second-course')))).toBe('queen-w');
  });

  it('never shows a figure of the side that moves first, and has a file in both looks', () => {
    for (const p of SEASON_1) for (const picture of [goalPicture(p), ...sealPictures([p])]) {
      if (!picture.includes('card')) expect(name(picture), p.id).toMatch(p.fen.split(' ')[1] === 'b' ? /-w$/ : /-b$/);
      for (const file of [picture, picture.replace('/ui/pieces/', '/ui/pixel/')]) expect(existsSync('public' + file), `${p.id}: ${file}`).toBe(true);
    }
  });

  it('shows your own piece only when the task names it', () => {
    const shown = (id: string) => name(goalPicture([...NEW_PACK, ...DAILY_NEW].find(p => p.id === id)!));
    expect(['hungry-guest', 'he-was-in-the-way', 'push-the-lady', 'a-leg-up', 'open-the-window'].map(shown)).toEqual(['king-shadow-b', 'queen-b', 'queen-w', 'pawn-w', 'queen-b']);
    for (const p of [...NEW_PACK, ...DAILY_NEW]) {
      const picture = goalPicture(p), mine = name(picture).endsWith(p.fen.split(' ')[1] === 'b' ? '-b' : '-w');
      for (const file of [picture, picture.replace('/ui/pieces/', '/ui/pixel/')]) expect(existsSync('public' + file), `${p.id}: ${file}`).toBe(true);
      if (mine) expect(['save-queen', 'crown-pawn', 'stuck'], p.id).toContain(p.goal);
    }
  });

  it('shows three different figures on each day, and no two days in a row look the same', () => {
    const days = DAILY_SETS.map(set => sealPictures(set.map(puzzle)).map(name));
    expect(days[27], '27 December').toEqual(['maester-w', 'knight-b', 'king-shadow-b']);
    // The first and the third puzzle have a King; the first gives him up, for the third has nobody else.
    expect(sealPictures(LAUNCH_SETS[79].map(puzzle)).map(name), '17 February, earlier save').toEqual(['pawn-b', 'back', 'king-spirit-w']);
    expect(days[79], '17 February').toEqual(['pawn-b', 'queen-b', 'king-spirit-w']);
    for (const [i, day] of days.entries()) {
      expect(new Set(day.map(picture => picture.replace(/-.*/, ''))).size, `set ${i + 1}: ${day}`).toBe(3);
      expect(day, `set ${i + 1}`).not.toEqual(days[i - 1]);
    }
  });
});
