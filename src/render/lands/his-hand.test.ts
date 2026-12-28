import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import * as dots from '../../interface/play/page/dots';
import { open as openLetters, widthOf } from '../../interface/play/page/letters';
import { cardLine, opponentLines, powerLines } from '../../interface/play/texts';
import { brief, cardPrompt, friendOf, HIS, HIS_PHONE, HIS_WINDOW, places, sayBoth, sayShort, wrapMove } from './his-hand';
import type { Box } from './sword';
import { seats } from '../../interface/play/rival/hand';
import { paintOrder } from './card-front';
import { PHONE_HAND } from './sword-phone';

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const meet = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

it('has a studio face or a pair of hand crops for every opponent card', async () => {
  for (const card of HIS) { const file = here(`../../../public/ui/lands/hand/his/${card}.webp`); expect(existsSync(file), card).toBe(true); const { width, height } = await sharp(file).metadata(); expect([[216, 76], [120, 84]], card).toContainEqual([width, height]); }
});

it('gives a finger 44 pixels on each of his cards, on his power and on the short scroll, clear of each other', () => {
  const window: Record<string, Box> = { ...HIS_WINDOW, menu: [650, 10, 60, 60] };
  expect(Math.min(HIS_WINDOW.cards[2] / 4, HIS_WINDOW.cards[3])).toBeGreaterThanOrEqual(44); expect(Math.min(HIS_PHONE.cards[2] / 4, HIS_PHONE.cards[3])).toBeGreaterThanOrEqual(66);
  const parts = Object.entries(window).filter(([name]) => !['words', 'aside'].includes(name)); // the paper under the words and under the moves is one and the same
  parts.forEach(([name, box], i) => { expect(Math.min(box[2], box[3]), name).toBeGreaterThanOrEqual(44); expect(box[1] + box[3], name).toBeLessThanOrEqual(151); for (const [other, two] of parts.slice(i + 1)) expect(meet(box, two), `${name} and ${other}`).toBe(false); });
  expect(meet(HIS_PHONE.cards, PHONE_HAND.foe)).toBe(false);
});

it('lays a button on the middle of every card', () => {
  for (const [phone, [x, , w]] of [[false, HIS_WINDOW.cards], [true, HIS_PHONE.cards]] as const) places(4, -1, phone).forEach(([middle], i) => { expect(middle).toBeGreaterThan(x + i * w / 4); expect(middle).toBeLessThan(x + (i + 1) * w / 4); });
});

it.each([false, true])('centres every shorter fan and keeps its faces apart (phone %s)', phone => {
  const [, , width] = phone ? HIS_PHONE.cards : HIS_WINDOW.cards, middle = (phone ? HIS_PHONE.cards : HIS_WINDOW.cards)[0] + width / 2;
  for (let mask = 1; mask < 16; mask++) {
    const hand = seats(4, mask, 'rival').map(seat => ({ spent: seat == null, seat: seat ?? 0 }));
    const at = places(hand.length, -1, phone, hand), xs = paintOrder(hand, -1).map(i => at[i][0]);
    if (xs.length) expect((xs[0] + xs[xs.length - 1]) / 2).toBe(middle);
    xs.slice(1).forEach((x, i) => expect(x - xs[i]).toBeGreaterThanOrEqual(110));
  }
});

it('opens the card that you touch: it stands straight above the board, and the others make room', () => {
  const rest = places(4, -1, false), open = places(4, 1, false);
  expect(open.map(([x], i) => x - rest[i][0])).toEqual([-7, 0, 13, 13]); expect(open[1][2]).toBe(0); expect(open[1][1] + 48).toBeLessThanOrEqual(151); expect(open.filter((_, i) => i !== 1).map(([, , lean]) => lean)).toEqual([-5, 2, 5]);
  expect(places(4, 1, true)[1]).toEqual([308, 142, 0]);
});

it('writes a move short, and leaves every other sentence as it is', () => {
  expect(brief('h4 to f3')).toBe('h4–f3'); expect(brief('Castles')).toBe('Castles'); expect(brief('swaps with d5')).toBe('swaps d5');
  expect(['swaps with Bishop', 'swaps with King', 'swaps with d5', 'Castles'].map(friendOf)).toEqual(['bishop', 'king', undefined, undefined]);
});

it('is a hand of buttons that say what a card does, only with the sword, and never the power of a king', () => {
  const page = readFileSync(here('../../interface/play/main.ts'), 'utf8'), from = page.indexOf('function addHisHand('), part = page.slice(from, page.indexOf('\n}\n', from));
  expect(page).toContain('cards(cpu()) && swordAsked() ? addHisHand(opponentGroup) : []'); expect(part).toContain('short: cardLine(id)'); expect(part).toContain('shown === res ? closeShown(res) : pressResource(res)'); expect(part).toContain('key: null');
  expect(page).toContain("res.card == null && res.subject.kind !== 'card' ?");
  expect(page.match(/\.play-opp \.play-his-hand'\)/g)).toHaveLength(2); // both places that stop the page
});

it('writes every rule of a power or a card completely on the short scroll, with and without a clock', () => {
  openLetters(dots); const said = [...Object.values(opponentLines), ...Object.values(powerLines), cardLine('March')]; expect(said.length).toBeGreaterThan(24);
  for (const words of said) for (const clock of [false, true]) {
    const { size, face, rows } = sayShort(words, clock); expect(rows.join(' '), words).toBe(words); expect(rows.length, `${words} ${clock}`).toBeLessThanOrEqual(3); if (rows.length > 2) expect(face, words).toBe(clock ? 'bold' : 'strong');
    for (const row of rows) expect(widthOf(row, size, face), row).toBeLessThanOrEqual(280);
  }
});

it('keeps a title above a short rule on the paper, and lets a long one run on into the rule', () => {
  openLetters(dots); expect(sayBoth('Shadow King plays Curse.', 'Pawn moves.')).toEqual({ size: 18, said: 'Pawn moves.' }); expect(sayBoth('Holy Light ends for your Rook on c1.', 'Shadow King plays Curse.').said).toContain('Shadow King plays Curse.');
  const body = 'Shadow King plays Fire Starter.'; for (const effect of ['Holy Light', 'Ice Wall', 'Firewall', 'Mercy']) for (const whose of ['your', 'the enemy']) for (const piece of ['Queen', 'Paladin', 'Maester']) for (const title of [`${effect} ends for ${whose} ${piece} on g4.`, `${effect} ends; ${whose} ${piece} on g4 leaves the board.`]) {
    const { size: one, said } = sayBoth(title, body); if (one) { expect(widthOf(title, one, 'strong'), title).toBeLessThanOrEqual(268); expect(said).toBe(body); continue; }
    const { size, face, rows } = sayShort(said, false); expect(rows.join(' ')).toBe(`${title} ${body}`); expect(rows.length, title).toBeLessThanOrEqual(3); for (const row of rows) expect(widthOf(row, size, face), row).toBeLessThanOrEqual(280);
  }
});

it('keeps the words of a move beside its sign, and gives a card its name alone when more has no room', () => {
  openLetters(dots); expect(wrapMove('Fire Starter: Beast captures Rook', 66)).toEqual(['Fire', 'Starter']); expect(wrapMove('Earthquake on e1', 66)).toEqual(['Earth-', 'quake']); expect(wrapMove('Hop: Rook', 66)).toEqual(['Hop:', 'Rook']);
  for (const card of ['Earthquake', 'Sacrifice', 'Salvation', 'Firewall', 'Control', 'Ice Wall', 'Fire Starter']) for (const row of wrapMove(`${card}: Beast captures Rook`, 66)) expect(widthOf(row, 14, 'strong'), row).toBeLessThanOrEqual(70);
});

it('keeps the next tap on the small paper even below a clock', () => {
  openLetters(dots);
  for (const [card, cue] of [['Firewall', 'Tap your King.'], ['Freeze', 'Choose an enemy piece.'], ['Vault', 'Choose one of your pieces.']] as const) {
    const body = powerLines[card]!, { rows, head } = cardPrompt(cue, body);
    expect(rows.slice(0, head).join(' ')).toBe(cue);
    expect(rows.slice(head).join(' ')).toBe(body);
    expect(rows.length).toBeLessThanOrEqual(3);
    for (const row of rows) expect(widthOf(row, 14, 'bold')).toBeLessThanOrEqual(276);
  }
  const ask = 'Tap a marked gap between two enemies.';
  expect(cardPrompt(ask, powerLines.CrashLanding!).rows.join(' ')).toContain(ask);
});
