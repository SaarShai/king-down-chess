import { describe, expect, it, vi } from 'vitest';
import { setDial } from './dial';
import { crestOf, landOf, nextOf, waysOf, wordsOf } from './end';
import { landOf as ofRival } from '../../../render/lands/pick';

vi.mock('./after.css', () => ({}));

describe('the end of a match with the sword', () => {
  it('names the winner and how it ended, and lets the reason speak alone when there was no mate', () => {
    expect(wordsOf({ title: 'You win', lines: ['The Flame King’s crown is yours.', 'Your Rook gave checkmate on move 1.'] }, 'win')).toEqual({ title: 'You win', said: 'The Flame King’s crown is yours.', why: 'Your Rook gave checkmate on move 1.' });
    expect(wordsOf({ title: 'You lose', lines: ['The Flame King wins.', 'You resigned.'] }, 'loss')).toEqual({ title: 'You lose', said: 'You resigned.', why: undefined });
    expect(wordsOf({ title: 'You lose', lines: ['The Flame King wins.', '“Your time ran out. The match is mine.” The Archer shot your Queen on move 9.'] }, 'loss')).toEqual({ title: 'You lose', said: 'Your time ran out.', why: 'The Archer shot your Queen on move 9.' });
    expect(wordsOf({ title: 'Draw', lines: ['Neither side can checkmate.'] }, 'draw')).toMatchObject({ title: 'Draw', said: 'Neither side can checkmate.' });
  });
  it('shares the paper between two ways when there is nothing to look back at', () => {
    expect(waysOf([{ id: 'to-home', text: 'Home', sign: 'end-home' }, { id: 'to-share', text: 'Share', sign: 'end-share' }])).toBe('two');
  });
  it('hangs one cloth: the crown, the beaten king, the clock or the scales', () => {
    expect(crestOf({ hangs: 'ends/prize-flame', lines: ['', ''] }, 'win').name).toBe('prize-flame');
    expect(crestOf({ hangs: 'ends/lose-spirit', lines: ['The Flame King wins.', '“Your time ran out. The match is mine.”'] }, 'loss').name).toBe('lose-time');
    expect(crestOf({ hangs: 'ends/lose-spirit', lines: ['The Flame King wins.', '“Your time ran out. The match is mine.”', 'Try an easier match.'] }, 'loss').name).toBe('lose-time');
    expect(crestOf({ hangs: '', lines: ['Too long without a capture.'] }, 'draw').name).toBe('draw');
    expect(crestOf({ hangs: '', lines: ['The Spirit King wins.', 'Checkmate.'] }, 'loss')).toEqual({ at: [0, 0], mid: 359 });
  });
  it('leaves the side out only where the picture has none', () => {
    expect(nextOf({ hangs: 'ends/ghost-flame', next: 'Play again as Black' }, 'win')).toBe('Play again');
    expect(nextOf({ hangs: 'ends/lose-spirit', next: 'Play again as Black' }, 'loss')).toBe('Play again as Black');
  });
});

it('gives each land its own parts on a phone, by the name that the match gives it', () => { expect(['Flame', 'Frost', 'Mud', 'Shadow', 'Spirit', 'Stratus'].map(king => landOf(ofRival(king.toLowerCase())))).toEqual(['flame', 'frost', 'mud', 'shadow', 'spirit', 'stratus']); expect(landOf(undefined)).toBe('flame'); });

it('says the time of the match on the right dial, inside its glass, and leaves 5:00 as it is drawn', () => {
  const drawn = (time: string) => { const dots: number[][] = []; setDial({ fillStyle: '', fillRect: (...box: number[]) => { dots.push(box); } } as never, [60, 0], time); return dots; };
  expect(drawn('5:00')).toEqual([]); expect(drawn('')).toEqual([]);
  for (const time of ['1:00', '3:00', '10:00', '15:00']) { const [ground, ...ink] = drawn(time); expect(ground).toEqual([182, 79, 32, 11]); expect(ink.length, time).toBeGreaterThan(80); for (const [x, y, w, h] of ink) { expect(x, time).toBeGreaterThanOrEqual(182); expect(x + w, time).toBeLessThanOrEqual(214); expect(y).toBeGreaterThanOrEqual(80); expect(y + h, time).toBeLessThanOrEqual(90); } }
});

it('a friend result keeps the rematch reply separate from the reason for a win, draw or loss', () => {
  for (const outcome of ['win', 'draw', 'loss'] as const) {
    const title = outcome === 'draw' ? 'Draw' : outcome === 'win' ? 'You win' : 'You lose';
    const said = outcome === 'draw' ? 'You both agreed.' : 'Checkmate.';
    const why = 'Rematch offered. You play White next.';
    expect(wordsOf({ title, lines: [said, why], online: [] }, outcome)).toEqual({ title, said, why });
  }
});
