import { expect, it, vi } from 'vitest';
import { Game } from '../../../game';
import { POWERS_BALANCED } from '../../../rules/rules';
import { DraftTurn } from '../turn';
import { setFxMotion } from '../fx';
import { cardUsed, keepCardPress, layHand, seats } from './hand';

it.each([1, 2, 3, 4, 8])('closes a deal of %i without reordering it, through every use and return', count => {
  for (const row of ['own', 'rival', 'marks'] as const) for (let mask = 0; mask < 1 << count; mask++) {
    const slots = seats(count, mask, row);
    const visible = slots.filter(x => x != null);
    expect(visible).toEqual(seats(visible.length, 0, row));
    slots.forEach((x, i) => expect(x === null).toBe(cardUsed([0, mask], 1, i)));
    visible.forEach((x, i) => {
      if (i) expect(x - visible[i - 1]).toBeGreaterThanOrEqual(1);
      expect(x + visible[visible.length - i - 1]).toBeCloseTo(0);
    });
  }
});

it('keeps the little fan clear of the nearby power even with all four cards', () => {
  expect(seats(4, 0, 'marks')).toEqual([-12, -4, 4, 12]);
  expect(seats(4, 4, 'marks')).toEqual([-18, 0, null, 18]);
});

it('removes a button on departure, slides after arrival, and cancels a slide on Undo or Look back', () => {
  let flying = true, now = 0, frame: FrameRequestCallback;
  class Card {
    dataset: { seat?: string; spent?: string; notNow?: string } = {};
    style = { setProperty: vi.fn() };
    isConnected = true; disabled = false; returning = false;
    toggleAttribute(_name: string, value: boolean) { this.returning = value; }
    removeAttribute() { this.returning = false; }
    hasAttribute() { return this.returning; }
    closest() { return { querySelector: () => flying }; }
  }
  vi.stubGlobal('HTMLButtonElement', Card);
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frame = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  setFxMotion('normal', false);
  const cards = Array.from({ length: 4 }, () => new Card());
  const show = (mask: number, live = true) => layHand(cards as unknown as HTMLButtonElement[], mask, 'own', live);
  const tick = (n: number) => { for (let i = 0; i < n; i++) frame(now += 30); };
  const row = () => cards.map(c => c.disabled ? null : Number(c.dataset.seat));
  try {
    show(0);
    cards[2].dataset.notNow = 'true';
    show(2); tick(20);
    expect(row()).toEqual([-1.5, null, .5, 1.5]);
    flying = false;
    tick(5);
    expect(Number(cards[2].dataset.seat)).toBeCloseTo(.25);
    show(0); tick(10);
    expect(row()).toEqual(seats(4, 0, 'own'));
    show(2); tick(10);
    expect(row()).toEqual(seats(4, 2, 'own'));
    show(0); tick(2);
    expect(cards[1].disabled).toBe(true);
    show(15, false);
    expect(row()).toEqual([null, null, null, null]);
    setFxMotion('normal', true);
    show(0); show(5);
    expect(row()).toEqual(seats(4, 5, 'own'));
    show(0);
    expect(row()).toEqual(seats(4, 0, 'own'));
  } finally {
    setFxMotion('normal', true);
    vi.unstubAllGlobals();
    setFxMotion('normal', false);
  }
});

it('keeps a touch with its first card when the browser clicks the neighbour now under the finger', () => {
  const first = { dataset: { seat: '.5' }, contains: () => false, isConnected: true, click: vi.fn() };
  let target: object | null = first;
  const table = Object.assign(new EventTarget(), { closest: () => target });
  keepCardPress(table as unknown as HTMLElement);
  const down = () => table.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerType: 'touch', isPrimary: true }));
  const click = (detail = 1) => table.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail }));
  down();
  first.dataset.seat = '0'; target = {};
  expect(click()).toBe(false);
  expect(first.click).toHaveBeenCalledTimes(1);
  target = null; down(); target = first;
  expect(click()).toBe(false); // a press on empty land stays empty
  expect(click(0)).toBe(true); // keyboard
  expect(first.click).toHaveBeenCalledTimes(1);
});

it('March stays when blocked, Mirror spends its own slot, and Undo restores the same deal', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Freeze', 'March', 'MirrorB'], ['March']] });
  game.load(game.context.fromFen('4k3/7p/8/8/8/8/P7/4K3 w - - 0 5 u1.1'));
  const draft = new DraftTurn(game);
  expect(draft.armable('march')).toBe(false);
  expect(cardUsed(draft.position.used, 0, 1)).toBe(false);
  game.load(game.context.fromFen('4k3/7p/8/8/8/P7/8/4K3 w - - 0 5 u1.1'));
  const deal = () => [0, 1, 2].filter(i => !cardUsed(draft.position.used, 0, i));
  expect(deal()).toEqual([1, 2]);
  draft.stage(draft.legal.find(move => move.power === 'march' && move.via === 'mirrorb')!);
  expect(deal()).toEqual([1]);
  draft.undo();
  expect(deal()).toEqual([1, 2]);
  draft.stage(draft.legal.find(move => move.power === 'march' && !move.via)!);
  expect(deal()).toEqual([2]);
  expect(draft.armable('mirrorb')).toBe(false);
  expect(cardUsed(draft.position.used, 1, 0)).toBe(true);
});
