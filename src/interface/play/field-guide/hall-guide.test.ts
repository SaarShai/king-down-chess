import { thumbnail } from './hall-guide';
import { RELEASED_DEAL } from '../../../rules/registry';
import { existsSync } from 'node:fs';
import { beforeAll, expect, test, vi } from 'vitest';
import guide from 'virtual:field-guide';
import * as dots from '../page/dots';
import { open, widthOf } from '../page/letters';
import { matchLines } from '../../clips/lesson';
import { guidePromotion, newPromotionText, FOUR_PROMOTION, LINEUP_PROMOTION } from '../../../promotion-text';
import { DEFAULT_RULES, POWERS_OCTOBER } from '../../../rules/rules';
import { column, hallGuide, lay, lineOf, often, phoneArt, railOf } from './hall-guide';
import { isPainted, LAST_ROW } from './spot';

beforeAll(() => open(dots));
const shown = guide.entries.filter(({ id, section }) => ['piece', 'power', 'card'].includes(section) && isPainted({ entry: id }));

test('every page of the phone Guide has its picture', () => {
  // A picture that does not come leaves the page before it on the screen, so a missing file is a page that nobody can open.
  expect(shown.length).toBeGreaterThan(40);
  for (const entry of shown) expect(existsSync(new URL(`../../../../public${phoneArt(entry)}`, import.meta.url)), phoneArt(entry)).toBe(true);
});

test('Burn restricts the attacking piece, so a pawn can still be a target', () => {
  expect(lineOf(shown.find(entry => entry.id === 'card/Burn')!)).toContain('Your pawns, Guards and king cannot use Burn.');
});

test('Control excludes pushes, swaps and Guard captures in the Guide', () => {
  const control = lineOf(shown.find(entry => entry.id === 'card/Control')!);
  expect(control).toContain('No pawns, kings, pushes or swaps.');
  expect(control).toContain('Guards cannot capture.');
});

test('every rule of the phone Guide keeps all its words and stays inside its column', () => {
  for (const entry of shown) {
    const line = lineOf(entry), room = entry.section === 'piece' ? 206 : 424, { size, lines } = column(line, room, entry.section === 'card' ? [[24, 2], [22, 2], [20, 3]] : entry.section === 'power' ? [[24, 3], [22, 3], [20, 4]] : [[24, 5], [22, 6], [20, 6], [18, 7]]);
    expect(lines.length, entry.id).toBeLessThanOrEqual(entry.section === 'piece' ? 6 : entry.section === 'card' ? 3 : 4);
    expect(lines.join(' '), entry.id).toBe(line); expect(size, line).toBeGreaterThanOrEqual(20); for (const part of lines) expect(widthOf(part, size), part).toBeLessThanOrEqual(room);
  }
});

test('a line ends where a sentence ends, when there is room for it', () => {
  expect(column('Moves straight. Pieces block its path.', 206, [[24, 5]]).lines).toEqual(['Moves straight.', 'Pieces block', 'its path.']);
});

test('desktop pages show every word in two lines and retain the match rules', () => {
  for (const entry of shown) {
    const line = lineOf(entry), card = entry.section === 'card', room = card ? 484 : 480;
    const { size, lines } = card ? column(line, room, [[20, 1], [20, 2], [18, 2]]) : lay(line);
    expect(lines.length, entry.id).toBeLessThanOrEqual(2);
    expect(lines.join(' '), entry.id).toBe(line);
    for (const part of lines) expect(widthOf(part, size), part).toBeLessThanOrEqual(room);
  }
  const power = (key: string) => shown.find(e => e.id === 'power/' + key)!;
  for (const id of ['Freeze', 'Sacrifice', 'IceWall']) expect(often(power(id)), id).toContain('Once per match.');
  expect(often(power('Leap'))).toContain('3 uses.');
  expect(often(power('IceWall'), { ...DEFAULT_RULES, ...POWERS_OCTOBER })).toContain('2 uses.');
});

test('More rules keeps the lineup demo for the general Guide and follows the match when playing', () => {
  const general = newPromotionText + ' In Learn and Daily, choose a queen, rook, bishop or knight.';
  expect(matchLines()).toContain(general);
  expect(guidePromotion()).toEqual({ line: general, standard: false });
  expect(guidePromotion('lineup:RBAKGABR:RBAKGABR')).toEqual({ line: LINEUP_PROMOTION, standard: false });
  expect(guidePromotion('standard')).toEqual({ line: FOUR_PROMOTION, standard: true });
  expect(matchLines(FOUR_PROMOTION)).toContain(FOUR_PROMOTION);
  expect(matchLines(FOUR_PROMOTION)).not.toContain(general);
});

test('every live card in the Guide uses the same full picture as the reveal', () => {
  const cards = shown.filter(entry => entry.section === 'card');
  expect(cards.some(entry => entry.id === 'card/GiftRing')).toBe(RELEASED_DEAL.includes('GiftRing'));
  for (const entry of cards) expect(phoneArt(entry)).toBe(`/ui/lands/cards/${entry.id.split('/')[1].toLowerCase()}.webp`);
});

test('the row keeps distinct pieces, kings and the available cards in reading order', () => {
  const sample = shown[0];
  const pieces = railOf('New pieces', sample), kings = railOf('The six Kings', sample);
  expect(pieces.map(p => p.name)).toEqual(['Archer', 'Beast', 'Guard', 'Maester', 'Ogre', 'Paladin', 'King', 'Queen', 'Rook', 'Bishop', 'Knight', 'Pawn']);
  expect(kings).toHaveLength(6);
  expect(new Set(kings.map(k => k.king)).size).toBe(6);
  const all = railOf('Live cards', sample, true);
  expect(all).toEqual(shown.filter(e => e.section === 'card'));
  for (const card of all) {
    const path = card.id.split('/')[1].toLowerCase();
    expect(existsSync(new URL(`../../../../public${thumbnail(card)}`, import.meta.url)), path).toBe(true);
    expect(railOf('Live cards', card)).toContain(card);
  }
});

test('Last row on a phone shows the lineup and its own demo, and can return to Check', () => {
  vi.stubGlobal('location', { search: '?bar=sword' });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('390px') }));
  try {
    const spot = { section: 'The match', entry: LAST_ROW }, go = vi.fn();
    expect(isPainted(spot)).toBe(true);
    const page = hallGuide(spot, { go }).first();
    expect(page.phone).toBe(true);
    expect(page.pictures).toContain('/ui/lands/guide/last-row.webp');
    const rule = page.words![1].text;
    expect(rule.replaceAll('\n', ' ')).toBe(newPromotionText + ' In Learn and Daily, choose a queen, rook, bishop or knight.');
    expect(rule.split('\n').length).toBeLessThanOrEqual(4);
    expect(page.keys.find(key => key.marks?.['aria-current'] === 'true')?.id).toBe('Last row');
    expect(page.keys.some(key => key.id === 'watch')).toBe(true);
    page.keys.find(key => key.id === 'Check')!.press();
    expect(go).toHaveBeenCalledWith('The match', undefined);
  } finally { vi.unstubAllGlobals(); }
});
