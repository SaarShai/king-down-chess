import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as dots from './dots';
import { covers, drop, type Face, fit, line, open, sizeOf, widthOf, wrap } from './letters';

beforeAll(() => open(dots));
/** A line as rows of text, to read a fault with the eye. */
const drawn = (text: string, size: number, face: Face = 'bold') => { const { width, at } = line(text, size, face), top = Math.max(...at.map(([, letter]) => letter.top)), low = Math.max(...at.map(([, letter]) => letter.h - letter.top)), rows = Array.from({ length: top + low }, () => new Uint8Array(width)); for (const [x, letter] of at) letter.on.forEach((on, i) => { if (on) rows[top - letter.top + Math.floor(i / letter.w)][x + i % letter.w] = 1; }); return rows; };
/** Closed white fields of a drawing: an o has one, a B has two. */
const fields = (rows: Uint8Array[]) => {
  const w = rows[0].length + 2, h = rows.length + 2, seen = new Uint8Array(w * h); let n = -1;
  rows.forEach((row, y) => row.forEach((on, x) => { if (on) seen[(y + 1) * w + x + 1] = 1; }));
  for (let start = 0; start < seen.length; start++) { if (seen[start]) continue; n++; const todo = [start]; seen[start] = 1; while (todo.length) { const at = todo.pop()!, x = at % w; for (const next of [x ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) if (next >= 0 && next < seen.length && !seen[next]) { seen[next] = 1; todo.push(next); } } }
  return n;
};
const CUT = Object.keys(dots.CUTS).map(name => [name.replace(/\d+/, ''), Number(name.replace(/\D+/, ''))] as [Face, number]);

describe('the letters of the game', () => {
  it('have every sign that the texts of the game use', () => {
    const shown = readFileSync('src/interface/play/texts.ts', 'utf8').match(/[^\x00-\x7f]/gu) ?? [];
    expect([...new Set(shown)].filter(sign => !covers(sign))).toEqual([]);
    expect(Array.from({ length: 94 }, (_, n) => String.fromCharCode(33 + n)).filter(sign => /[\w.,:;!?'"()[\]/&+\-%#*=<>@]/.test(sign) && !covers(sign))).toEqual([]);
    expect(covers('Jürgen')).toBe(false); expect(covers('Spirit King')).toBe(true);
  });
  it('are whole at every size: no field of a letter is filled, none is open', () => {
    // 6 and 9 may close the small field of their tail as well, as in the approved strike.
    const want: Record<string, number[]> = { a: [1], b: [1], d: [1], e: [1], o: [1], p: [1], q: [1], g: [2], A: [1], B: [2], D: [1], O: [1], P: [1], R: [1], 0: [1], 4: [1], 6: [1, 2], 8: [2], 9: [1, 2], c: [0], C: [0], G: [0], S: [0], s: [0], n: [0], u: [0], h: [0], 3: [0], 5: [0], 2: [0] };
    const wrong = CUT.flatMap(([face, size]) => Object.entries(want).filter(([c, n]) => !n.includes(fields(drawn(c, size, face)))).map(([c]) => `${c} ${face} ${size}: ${fields(drawn(c, size, face))}`)); expect(wrong).toEqual([]);
  });
  it('have the heights of the approved pages', () => {
    // From the letters of those pages: size, then the rows of an x and of an H.
    for (const face of ['bold', 'strong'] as const) for (const [size, x, capital] of [[30, 15, 21], [24, 12, 17], [22, 11, 16], [20, 10, 14], [18, 9, 13]]) expect([face, size, drawn('x', size, face).length, drawn('H', size, face).length]).toEqual([face, size, x, capital]);
    // The match is heavier than the pages, at the same height.
    const ink = (face: Face) => line('Look back', 20, face).at.reduce((sum, [, letter]) => sum + letter.on.reduce((all, on) => all + on, 0), 0); expect(ink('strong')).toBeGreaterThan(ink('bold') * 1.1);
  });
  it('keep one clear dot between two letters, also across a corner, and a pair has one gap everywhere', () => {
    for (const [face, size] of CUT) for (const word of ['Flame King', 'Look back', 'rfty', 'VAWATo', 'g8 to f6', 'Vegja']) {
      const { at } = line(word, size, face), taken = new Map<number, number>(), key = (x: number, y: number) => (y + 100) * 4096 + x + 1;
      at.forEach(([x, letter], n) => letter.on.forEach((on, i) => { if (on) taken.set(key(x + i % letter.w, Math.floor(i / letter.w) - letter.top), n); }));
      const touching = [...taken].filter(([place, n]) => [-1, 0, 1].some(dy => [-1, 0, 1].some(dx => { const other = taken.get(place + dy * 4096 + dx); return other !== undefined && other !== n; })));
      expect(touching.length, `${word} ${face} ${size}`).toBe(0);
    }
    const gapOf = (text: string, n: number) => { const { at } = line(text, 20); return at[n + 1][0] - at[n][0] - at[n][1].w; }; expect([gapOf('a book ok', 3), gapOf('a book ok', 5)]).toEqual([gapOf('Look', 2), gapOf('Look', 2)]);
  });
  it('break a text into lines, and keep a number with its word', () => {
    const rows = wrap('Keep every threat for 3 moves and win', 20, 130); expect(rows.join(' ')).toBe('Keep every threat for 3 moves and win'); expect(rows.every(row => widthOf(row, 20) <= 130)).toBe(true); expect(rows.some(row => row.endsWith(' 3'))).toBe(false);
    expect(fit('Continue', 32, 60)).toEqual({ size: expect.any(Number), lines: ['Continue'] }); expect(widthOf('Continue', fit('Continue', 32, 90).size)).toBeLessThanOrEqual(90); expect(fit('Continue', 32, 400).size).toBe(32);
    expect(sizeOf(33)).toBe(32); expect(sizeOf(4)).toBe(14); expect(() => line('a', 33)).toThrow(); expect(drop(20)).toBe(7);
  });
});
