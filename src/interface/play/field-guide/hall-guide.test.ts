import { existsSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import guide from 'virtual:field-guide';
import * as dots from '../page/dots';
import { open, widthOf } from '../page/letters';
import { column, lineOf, phoneArt } from './hall-guide';
import { isPainted } from './spot';

beforeAll(() => open(dots));
const shown = guide.entries.filter(({ id, section }) => ['piece', 'power', 'card'].includes(section) && isPainted({ entry: id }));

test('every page of the phone Guide has its picture', () => {
  // A picture that does not come leaves the page before it on the screen, so a missing file is a page that nobody can open.
  expect(shown.length).toBeGreaterThan(40);
  for (const entry of shown) expect(existsSync(new URL(`../../../../public${phoneArt(entry)}`, import.meta.url)), phoneArt(entry)).toBe(true);
});

test('every rule of the phone Guide keeps all its words and stays inside its column', () => {
  for (const entry of shown) {
    const line = lineOf(entry), room = entry.section === 'piece' ? 206 : 424, { size, lines } = column(line, room, entry.section === 'card' ? [[24, 2], [22, 2], [20, 3]] : entry.section === 'power' ? [[24, 3], [22, 3], [20, 4]] : [[24, 5], [22, 6], [20, 6], [18, 7]]);
    expect(lines.join(' '), entry.id).toBe(line); expect(size, line).toBeGreaterThanOrEqual(20); for (const part of lines) expect(widthOf(part, size), part).toBeLessThanOrEqual(room);
  }
});

test('a line ends where a sentence ends, when there is room for it', () => {
  expect(column('Moves straight. Pieces block its path.', 206, [[24, 5]]).lines).toEqual(['Moves straight.', 'Pieces block', 'its path.']);
});
