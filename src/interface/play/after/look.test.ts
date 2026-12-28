import { describe, expect, it, vi } from 'vitest';
import { Game } from '../../../game';
import { POWERS_BALANCED } from '../../../rules/rules';
import * as dots from '../page/dots';
import { open, widthOf } from '../page/letters';
import { cutsOf, middleRow, seat } from './look';
import { PLATE, SAID, reviewType, sentence } from './look-phone';
import { lookMarks, lookTurns } from './look-turns';

vi.mock('./look.css', () => ({})); vi.mock('./after.css', () => ({})); vi.mock('../../../render/lands/sword', () => ({ picture: () => undefined }));

describe('the slider of a match', () => {
  it('gives the gem a seat for each turn, on whole dots from end to end', () => {
    expect([0, 17, 36].map(at => seat(at, 36))).toEqual([-180, -10, 180]); expect(seat(3, 7)).toBe(-26);
  });
  it('cuts long after Black and short after White, and leaves cuts out before they touch', () => {
    const cuts = cutsOf([{ side: 0 }, { side: 1 }, { side: 0 }]); expect(cuts.map(cut => cut.long)).toEqual([true, false, true, false]);
    const many = cutsOf(Array.from({ length: 240 }, (_, i) => ({ side: (i % 2) as 0 | 1 }))); for (let i = 1; i < many.length; i++) expect(many[i].x - many[i - 1].x).toBeGreaterThanOrEqual(5);
  });
  it('keeps three rows on the paper at both ends', () => { expect([1, 2, 9, 18].map(row => middleRow(row, 18))).toEqual([2, 2, 9, 17]); expect(middleRow(1, 1)).toBe(1); });
});

describe('the turns of a match', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }] });
  game.playLan(['e2-e4', 'd7-d5', 'e4xd5']); game.play(game.legal.find(move => move.power === 'freeze')!); game.play(game.legal.find(move => !move.pass && !move.captures.length)!);
  it('gives a free power and the move after it one seat', () => {
    expect(lookTurns(game).map(({ step, move, side }) => [step, move, side])).toEqual([[1, 1, 0], [2, 1, 1], [3, 2, 0], [5, 2, 1]]);
    expect(lookTurns(game).slice(0, 3).map(({ text }) => text)).toEqual(['Pawn e2→e4', 'Pawn d7→d5', 'Pawn e4×d5']);
  });
  it('marks the last move, and at the costly turn what the rival did next', () => {
    expect(lookMarks(game, 0)).toBeUndefined(); expect(lookMarks(game, 2, true)).toEqual({ from: 51, to: 35, newest: false, blow: { from: 28, to: 35 } }); expect(lookMarks(game, 5)).toMatchObject({ newest: true, blow: undefined });
  });
});

describe('the page after a match on a phone', () => {
  it('fits the review above the board without flattening its type on a short phone', () => {
    open(dots);
    for (const scale of [.53, .6, .68, .8, 1]) for (const count of [1, 2, 3, 4]) {
      const { head, title, link, first, step } = reviewType(scale, count);
      expect(widthOf('Look back', title)).toBeLessThan(202);
      expect(widthOf('Moves', link)).toBeLessThan(90);
      expect(first - head).toBeGreaterThan(title / 2 + 7);
      expect(step).toBeGreaterThanOrEqual(14);
      expect(first + step * (count - 1)).toBeLessThan(283 * scale);
    }
  });
  it('has a seat for each turn from end to end of its longer way', () => { expect([0, 17, 36].map(at => seat(at, 36, PLATE.half))).toEqual([-198, -11, 198]); expect(cutsOf([{ side: 0 }, { side: 1 }], PLATE.half).map(({ x }) => x)).toEqual([-198, 0, 198]); });
  it('breaks a sentence between its parts, as the approved page does', () => {
    open(dots); const lines = (text: string, face: 'bold' | 'regular' = 'bold') => sentence(text, 3, face).lines;
    expect(lines('Your Queen moves from e2 to d3.')).toEqual(['Your Queen moves', 'from e2 to d3.']); expect(lines('Your move here cost you the Queen.', 'regular')).toEqual(['Your move here cost you', 'the Queen.']); expect(lines('The enemy Pawn came to e5')).toEqual(['The enemy Pawn came to e5']); expect(lines('Before the first move.')).toEqual(['Before the first move.']);
  });
  it('never breaks a word and never leaves the paper, however long the tale is', () => {
    open(dots); const pushes = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(file => `The Knight on ${file}4 moves to ${file}5`).join('; ');
    const said = ['The enemy Knight captures the Pawn on d4 and ends on d4.', 'You use Freeze. The Queen on e4 misses its next turn. It can still give check.', 'The enemy uses Sacrifice. The enemy Pawn on e4 leaves and the enemy’s lost Paladin returns on d8.', `You use Earthquake on e4. ${pushes}.`, 'The Paladin moves to e5 and the enemy Ogre ends on e4.'];
    for (const text of said) for (const most of [2, 3]) for (const face of ['bold', 'regular'] as const) { const { lines, size, step } = sentence(text, most, face); expect(lines.length).toBeLessThanOrEqual(most > 2 ? 4 : 2); expect(lines.length * step).toBeLessThanOrEqual(84); for (const line of lines) expect(widthOf(line, size, face), line).toBeLessThanOrEqual(SAID.room); const all = lines.join(' '); expect(text.startsWith(all.replace(/\.$/, '')), all).toBe(true); expect(/[\w’]/.test(text[all.length - 1] ?? '')).toBe(false); }
  });
});
