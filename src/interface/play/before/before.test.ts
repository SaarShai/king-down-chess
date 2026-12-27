import { existsSync, readFileSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';
import { KINGS, type KingName, type PowerName } from '../../../rules/engine';
import { powerLines } from '../texts';
import { createDraft, DEFAULT_OPTIONS, readOptions } from '../new-game';
import { hasCards, hasPowers } from '../saved';
import { homeSeats, pickKing, seatKing, setFeatures } from '../setup-rules';
import * as cuts from '../page/dots';
import { covers, open, widthOf } from '../page/letters';
import { cardReason, choose, PHONE_KEYS } from './before';
import { heldAt, stopAt, PHONE_CLOCK_KEY } from './clock';
import { drawnHands, REACH } from './hands';
import { evenLines, fileOf, PAIR, ROW, RULE_ROOM, ruleLines, ruleSize } from './kings';
import { around, pictureName, PICTURES, pushed, spot } from './picture';

const lands = new URL('../../../../public/ui/lands/', import.meta.url);
const size = (file: URL) => { const data = readFileSync(file); const bits = data.readUInt32LE(21); return data.toString('latin1', 12, 16) === 'VP8X' ? [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1] : [(bits & 0x3fff) + 1, (bits >> 14 & 0x3fff) + 1]; };

const SMALL = [['vs-*', 585, 1266], ['you-*', 322, 690], ['you-*-box', 292, 137], ['pick-*', 585, 1266], ['pick-*-second', 585, 304], ['rival-*', 585, 1266], ['rival-*-more', 585, 764]] as const;

it('the pages before a match have a picture for each of the six kings, one dot for one pixel', () => {
  expect([...ROW].sort()).toEqual((Object.keys(KINGS) as KingName[]).sort());
  for (const king of ROW) {
    const name = fileOf(king);
    for (const [file, w, h] of [[`halls/${name}`, 718, 937], [`halls/${name}-more`, 718, 1500], [`match/vs-${name}`, 718, 937], [`match/you-${name}`, 718, 660], [`match/you-${name}-box`, 359, 118], [`match/pick-${name}`, 718, 937], [`match/pick-${name}-second`, 718, 197]] as const) {
      const at = new URL(`${file}.webp`, lands); expect(existsSync(at), file).toBe(true); expect(size(at), file).toEqual([w, h]); expect(statSync(at).size, file).toBeLessThan(620_000);
    }
  }
});

it('a phone has its own picture for each king and each step, and every rule stands whole in letters of 24', () => {
  open(cuts); expect(size(new URL('clock/phone.webp', lands))).toEqual([585, 1266]); expect(size(new URL('rooms/phone/friend.webp', lands))).toEqual([585, 1266]);
  for (const king of ROW) {
    for (const [file, w, h] of SMALL) { const at = new URL(`match/phone/${file.replace('*', fileOf(king))}.webp`, lands); expect(size(at), at.pathname).toEqual([w, h]); expect(statSync(at).size, at.pathname).toBeLessThan(620_000); }
    for (const power of PAIR[king]) { const lines = evenLines(powerLines[power] ?? '', 24, 452); expect(lines.length, power).toBeLessThanOrEqual(3); expect(lines.join(' ')).toBe(powerLines[power]); for (const line of lines) expect(widthOf(line, 24, 'regular'), line).toBeLessThanOrEqual(452); }
  }
});

it('each rule of a power stands in at most three lines, whole and in the letters of the game', () => {
  open(cuts);
  for (const king of ROW) {
    expect([...PAIR[king]].sort(), king).toEqual([...KINGS[king]].sort());
    for (const power of PAIR[king]) { const size = ruleSize(power, RULE_ROOM, 3), lines = ruleLines(power, RULE_ROOM, size); expect(lines.length, power).toBeLessThanOrEqual(3); expect(lines.join(' ')).toBe(powerLines[power]); expect(covers(lines.join(' ')), power).toBe(true); for (const line of lines) expect(widthOf(line, size, 'regular'), line).toBeLessThanOrEqual(RULE_ROOM); }
  }
});

it('the newest wish wins: every king and every power can be taken, with Powers off and with Cards on too', () => {
  for (const setup of ['pieces', 'powers', 'cards', 'both'] as const) for (const own of [true, false]) for (const king of ROW) for (const power of [undefined, ...PAIR[king]] as (PowerName | undefined)[]) {
    const from = homeSeats(createDraft({ setup, level: 'casual', sideChoice: 'light', options: readOptions(DEFAULT_OPTIONS) }), false), next = choose(from, own, king, power), { draft } = next, name = `${setup} ${own ? 'you' : 'bot'} ${king} ${power}`;
    expect(hasPowers(draft.setup), name).toBe(true); expect(seatKing(draft, own), name).toBe(king); if (power) expect(draft.game.rules.kings[own ? draft.player : draft.player ^ 1]?.power, name).toBe(power);
    // Only a king who has no place in a match with cards turns Cards off.
    if (!hasCards(setup)) expect(hasCards(draft.setup), name).toBe(false);
  }
  const seats = homeSeats(createDraft({ setup: 'powers', level: 'casual', sideChoice: 'light', options: readOptions(DEFAULT_OPTIONS) }), false);
  expect(hasPowers(setFeatures(seats, ['powers'], false).seats.draft.setup)).toBe(false);
});

it('cards that a king had no place for come back with the next king, and the other king keeps his seat', () => {
  const start = (setup: 'both' | 'powers') => homeSeats(createDraft({ setup, level: 'casual', sideChoice: 'light', options: readOptions(DEFAULT_OPTIONS) }), false);
  const flame = choose(start('both'), false, 'Flame', undefined, true); expect(hasCards(flame.draft.setup)).toBe(false);
  const shadow = choose(flame, false, 'Shadow', undefined, true); expect([hasCards(shadow.draft.setup), seatKing(shadow.draft, false)]).toEqual([true, 'Shadow']);
  expect(hasCards(choose(flame, false, 'Shadow').draft.setup)).toBe(false);
  // Flame was chosen, Cards brought Shadow onto his seat, and Shadow stays when you take another king.
  const dealt = setFeatures(pickKing(start('powers'), false, 'Flame')!, ['cards'], true).seats, seen = seatKing(dealt.draft, false);
  const mine = choose(dealt, true, seen === 'Mud' ? 'Shadow' : 'Mud', undefined, true); expect(seatKing(mine.draft, false)).toBe(seen);
});

it('explains forced Cards changes on either seat, but stays silent for a compatible or deliberate choice', () => {
  const start = homeSeats(createDraft({ setup: 'both', level: 'casual', sideChoice: 'light', options: readOptions(DEFAULT_OPTIONS) }), false);
  expect(cardReason(start.draft, true)).toBe('');
  for (const own of [true, false]) {
    for (const [king, power, name] of [['Frost', 'Freeze', 'Frost'], ['Flame', 'Strike', 'Flame'], ['Stratus', 'Flight', 'Sky'], ['Mud', 'Leap', 'Leap']] as const) {
      const picked = choose(start, own, king, power, true);
      expect(cardReason(picked.draft, true)).toBe(`Choosing ${name} turns Cards off.`);
      const dealt = setFeatures(picked, ['cards'], true).seats;
      expect(cardReason(dealt.draft, true)).toBe(`Turn Cards off to use ${name}.`);
      const restored = setFeatures(dealt, ['cards'], false).seats;
      expect(restored.draft.game.rules.kings[own ? 0 : 1]).toEqual({ king, power });
      expect(cardReason(restored.draft, false)).toBe('');
      expect(cardReason(choose(picked, own, 'Mud', 'March', true).draft, true)).toBe('');
    }
  }
});

it('names both conflicting choices in one line on the short phone', () => {
  open(cuts);
  const start = homeSeats(createDraft({ setup: 'both', level: 'casual', sideChoice: 'light', options: readOptions(DEFAULT_OPTIONS) }), false);
  const picked = choose(choose(start, true, 'Frost', 'Freeze', true), false, 'Flame', 'Strike', true);
  const off = cardReason(picked.draft, true), on = cardReason(setFeatures(picked, ['cards'], true).seats.draft, true);
  expect(off).toBe('Choosing Frost or Flame turns Cards off.');
  expect(on).toBe('Turn Cards off to use Frost and Flame.');
  for (const line of [off, on]) expect(widthOf(line, 24)).toBeLessThanOrEqual(540);
});

it('a Pawn of the clock stops on the nearest time and never leaves its row', () => {
  expect([0, 301, 365, 367, 431, 561, 900].map(x => stopAt(x, 'turn'))).toEqual([0, 0, 0, 1, 1, 2, 2]);
  expect([0, 236, 366, 496, 626, 900].map(x => stopAt(x, 'match'))).toEqual([0, 0, 1, 2, 3, 3]);
  expect([heldAt(10, 'turn'), heldAt(700, 'turn'), heldAt(700, 'match')]).toEqual([301, 561, 626]);
  // On a phone the same row begins on another dot.
  expect([0, 162, 292, 422, 585].map(x => stopAt(x, 'turn', 162))).toEqual([0, 0, 1, 2, 2]); expect([heldAt(0, 'match', 97), heldAt(585, 'match', 97)]).toEqual([97, 487]);
});

it('the hands of the clocks turn, and come back to their first drawing', () => {
  const dots = (clock: number, frame: number) => Buffer.from(drawnHands(clock, frame)).toString('base64');
  expect(dots(0, 1)).not.toBe(dots(0, 0)); expect(dots(1, 1)).not.toBe(dots(1, 0)); expect(dots(0, 180)).toBe(dots(0, 0)); expect(dots(1, 90)).toBe(dots(1, 0)); expect(drawnHands(0, 0)).toHaveLength((2 * REACH + 1) ** 2 * 4);
});

it('the row of round pictures has a painting for each name, and goes round by the shorter way', () => {
  open(cuts);
  for (const name of PICTURES) { const at = new URL(`picture/${name}.webp`, lands); expect(size(at), name).toEqual([652, 412]); expect(statSync(at).size, name).toBeLessThan(60_000); expect(covers(pictureName(name)), name).toBe(true); }
  expect(size(new URL('picture/hall.webp', lands))).toEqual([718, 937]); expect(size(new URL('picture/table.webp', lands))).toEqual([718, 100]);
  // At rest the sizes are those of the paintings, so no dot is drawn anew.
  expect([0, 1, -1].map(s => spot(s).size)).toEqual([412, 240, 240]); expect(spot(-1).x + spot(1).x).toBe(2 * spot(0).x);
  expect([0, 1, 5].map(i => around(i, 0, 6))).toEqual([0, 1, -1]); expect([5, 0, 1].map(i => around(i, 5.5, 6))).toEqual([-.5, .5, 1.5]); expect(pushed(2, -342)).toBe(3);
});

it('leaves room for one finger on the short phone without sending Play to the clock', () => {
  for (const [, top, w, h] of [...Object.values(PHONE_KEYS), PHONE_CLOCK_KEY]) {
    expect(Math.min(w, h) * .54).toBeGreaterThanOrEqual(44);
    expect(top + h).toBeLessThanOrEqual(1230);
  }
  expect(PHONE_KEYS.clock[1] + PHONE_KEYS.clock[3]).toBeLessThanOrEqual(PHONE_KEYS.play[1]);
});
