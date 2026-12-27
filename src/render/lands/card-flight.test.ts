import { DEAL_CARDS } from '../../content/cards';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { afterEach, expect, it, vi } from 'vitest';
import { cardFlight, LARGE, lit, openAt, poseAt, THEIRS, YOURS } from './card-flight';
import { flyCard, setCardWay } from './card-way';

const here = (name: string) => fileURLToPath(new URL(`../../../public/ui/lands/${name}.webp`, import.meta.url));
afterEach(() => { setCardWay(undefined); vi.unstubAllGlobals(); });

it('has the small and the large picture of every card with a new painting', async () => {
  expect([...LARGE].sort()).toEqual([...new Set([...DEAL_CARDS, 'GiftRing'].map(id => id.toLowerCase()))].sort());
  for (const id of LARGE) for (const [name, size] of [[`hand/${id}`, [168, 84]], [`cards/${id}`, [480, 240]]] as const) {
    expect(existsSync(here(name)), name).toBe(true); const { width, height } = await sharp(here(name)).metadata(); expect([width, height], name).toEqual(size);
  }
});

it('opens the picture inside the board, and never over the piece that takes the card', () => {
  for (const phone of [false, true]) for (let x = 60; x <= (phone ? 540 : 650); x += 45) for (let y = phone ? 340 : 200; y <= (phone ? 780 : 690); y += 30) {
    const { at: [cx, cy], w, h } = openAt([x, y], phone), [left, right] = phone ? [24, 561] : [58, 660];
    expect(cx - w / 2).toBeGreaterThanOrEqual(left); expect(cx + w / 2).toBeLessThanOrEqual(right);
    expect(cy + h / 2 <= y - 70 || cy - h / 2 >= y + 10, `${x} ${y}`).toBe(true); // over its head or under its feet
  }
});

it('begins on the card and ends on the picture at rest, for both hands and both screens', () => {
  for (const his of [false, true]) for (const phone of [false, true]) {
    const open = openAt([300, 480], phone), from = his ? [420, 100] as const : [500, 780] as const, first = poseAt(0, from, open, his), last = poseAt(36, from, open, his);
    expect(Math.hypot(first.x - from[0], first.y - from[1])).toBeLessThan(5); expect([Math.round(last.x), Math.round(last.y)]).toEqual([...open.at]); expect(Math.abs(last.w - open.w)).toBeLessThan(2); expect(Math.abs(last.h - open.h)).toBeLessThan(2);
    expect([last.yaw, last.pitch, last.roll].every(turn => Math.abs(turn) < .01)).toBe(true); expect(poseAt(50, from, open, his)).toEqual(last);
  }
  expect([YOURS.length, THEIRS.length]).toEqual([13, 13]);
  // The light leans by .08 at either end of the card: at rest nothing of the small picture is left.
  expect(lit(0)).toBeLessThan(-.08); expect(lit(36)).toBeGreaterThan(1.08);
});

it('flies only where the sword stands with a hand and motion is on', () => {
  const played = { id: 'icewall', name: 'Ice Wall', his: false, from: [1, 1], feet: [2, 2] } as const, sword = {}, game = (kind: string | undefined) => ({ dataset: { sword: kind }, querySelector: () => sword }) as unknown as HTMLElement;
  vi.stubGlobal('document', { hidden: false, documentElement: { dataset: { motion: 'reduce' } } });
  expect(cardFlight(game('hand'), played)).toBeUndefined(); expect(cardFlight(game(undefined), played)).toBeUndefined(); expect(flyCard(game('hand'), played)).toBeUndefined();
  const offer = vi.fn(); setCardWay(offer); flyCard(game('hand'), played); expect(offer).toHaveBeenCalledOnce();
});

it('leaves the ordinary card cue available while the small picture is still loading', () => {
  vi.stubGlobal('document', { hidden: false, documentElement: { dataset: {} } });
  vi.stubGlobal('Image', class { complete = false; naturalWidth = 0; });
  const game = { dataset: { sword: 'hand' }, querySelector: () => ({}) } as unknown as HTMLElement;
  expect(cardFlight(game, { id: 'freeze', name: 'Freeze', his: false, from: [1, 1], feet: [2, 2] })).toBeUndefined();
});
