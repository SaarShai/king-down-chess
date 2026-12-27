import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openCrownOffer, type CrownOfferOptions } from './offer';
import { gesture, offerPortrait } from './offer-portrait';
import { pixelOffer } from '../../render/pixel/offer';

vi.mock('./offer-portrait', async original => ({
  ...await original<typeof import('./offer-portrait')>(),
  offerPortrait: vi.fn(() => ({ ready: () => true, draw: vi.fn(), dispose: vi.fn() })),
}));
vi.mock('../../render/pixel/offer', () => ({ pixelOffer: vi.fn(() => ({ ready: () => true, draw: vi.fn(), dispose: vi.fn() })) }));

class NodeStub extends EventTarget {
  children: NodeStub[] = [];
  dataset: Record<string, string> = {};
  isConnected = true;
  textContent = '';
  attrs = new Map<string, string>();
  get ownerDocument() { return document; }
  append(...children: NodeStub[]) { this.children.push(...children); }
  contains(target: NodeStub) { return this === target || this.children.includes(target); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  getAttribute(name: string) { return this.attrs.get(name); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  querySelector() { return null; }
  showModal() {}
  close() {}
  focus() { active = this; }
  click() { this.dispatchEvent(new Event('click')); }
  remove() { this.isConnected = false; }
}
let active: NodeStub;
const media = Object.assign(new EventTarget(), { matches: false });

function open(extra: Partial<CrownOfferOptions> = {}) {
  const onAccept = vi.fn(), onDecline = vi.fn(), pixelPose = vi.fn();
  const api = openCrownOffer({
    board: document.body, side: 1, name: 'Shadow King', mode: 'paper', motion: 'normal',
    sound: false, onAccept, onDecline, pixelPose, ...extra,
  });
  const dialog = document.body.children[0] as unknown as NodeStub;
  const [, , accept, decline] = dialog.children[1].children;
  return { ...api, dialog, accept, decline, onAccept, onDecline, pixelPose };
}

beforeEach(() => {
  vi.useFakeTimers();
  const body = new NodeStub();
  active = body;
  vi.stubGlobal('HTMLElement', NodeStub);
  vi.stubGlobal('document', { body, activeElement: body, createElement: () => new NodeStub() });
  vi.stubGlobal('matchMedia', () => media);
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  media.matches = false;
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('lowers the weapon, grips the rim before lifting, then offers it in both palms', () => {
  expect(gesture(.24).reach).toBe(0);
  expect(gesture(.26)).toMatchObject({ lower: 1, lift: 0 });
  expect(gesture(.48)).toMatchObject({ reach: 1, lift: 0 });
  expect(gesture(.62).rim).toBeLessThan(gesture(.48).rim);
  expect(gesture(1)).toMatchObject({ open: 1, offer: 1, wrist: gesture(1).rim - 5 });
  expect(gesture(1).width).toBeGreaterThan(gesture(0).width);
});

it('speaks of his crown only when the player can win it', () => {
  const said = (extra: Partial<CrownOfferOptions>) => {
    (document.body as unknown as NodeStub).children.length = 0;
    const { dialog, close } = open(extra), [, words] = dialog.children[1].children, out = [dialog.getAttribute('aria-label'), words.textContent];
    close();
    return out;
  };
  expect(said({})).toEqual(['The Shadow King offers to give up.', '“You have earned this win.”']);
  expect(said({ winsCrown: true })).toEqual(['The Shadow King offers you his crown.', '“You have earned my crown.”']);
});

it('waits for the decision even without animation frames and delivers one result after the knee', () => {
  const offer = open();
  vi.advanceTimersByTime(2400);
  expect(offer.dialog.dataset.phase).toBe('hold');
  expect(active).toBe(offer.accept);
  expect(offer.onAccept).not.toHaveBeenCalled();
  offer.accept.click();
  offer.decline.click();
  offer.restore();
  expect(offer.onAccept).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(offer.onAccept.mock.calls).toEqual([['The Shadow King gave up.']]);
  expect(offer.onDecline).not.toHaveBeenCalled();
  expect(offer.pixelPose).not.toHaveBeenCalled();
  expect(active).toBe(document.body);
});

it('restores a pending Pixel choice and returns the pose on Escape within 800 ms', () => {
  const offer = open({ mode: 'pixel', side: 0, name: 'Spirit King' });
  offer.restore(); offer.restore();
  expect(pixelOffer).toHaveBeenCalledWith(expect.anything(), 'Spirit', 0);
  expect(offerPortrait).not.toHaveBeenCalled();
  offer.dialog.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  vi.advanceTimersByTime(800);
  expect(offer.onDecline).toHaveBeenCalledTimes(1);
  expect(offer.onAccept).not.toHaveBeenCalled();
  expect(offer.pixelPose.mock.calls.flat()).toEqual(['lift', 'hold', 'return', 'clear']);
});

it('shortens the lift on a tap and cancels an unfinished acceptance silently', () => {
  const offer = open();
  offer.dialog.click();
  expect(offer.dialog.dataset.phase).toBe('hold');
  offer.accept.click();
  offer.close(); offer.close();
  vi.runAllTimers();
  expect(offer.onAccept).not.toHaveBeenCalled();
  expect(offer.onDecline).not.toHaveBeenCalled();
});

it.each([
  ['symbols', 'normal', false], ['pixel', 'off', false], ['pixel', 'normal', true], ['paper', 'off', false], ['paper', 'normal', true],
] as const)('starts at the choice in %s with motion %s and reduced motion %s, and has no exit delay', (mode, motion, reduced) => {
  media.matches = reduced;
  const offer = open({ mode, motion });
  expect(offer.dialog.dataset.phase).toBe('hold');
  expect(pixelOffer).toHaveBeenCalledTimes(mode === 'pixel' ? 1 : 0);
  expect(vi.mocked(offerPortrait).mock.calls.map(call => call[3])).toEqual(mode === 'paper' ? [false] : []);
  expect(offer.pixelPose.mock.calls.flat()).toEqual(mode === 'pixel' ? ['hold'] : []);
  offer.decline.click();
  expect(offer.onDecline).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('guards taps from the first visible frame, including a press released after the guard', () => {
  const offer = open();
  const tap = () => offer.dialog.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail: 1 }));
  expect(tap()).toBe(false);
  vi.advanceTimersByTime(2080);
  expect(offer.dialog.dataset.phase).toBe('hold');
  vi.advanceTimersByTime(399);
  expect(tap()).toBe(false);
  expect(offer.dialog.dataset.ready).toBeUndefined(); // the choice is not on the page while a press on it is lost
  offer.dialog.dispatchEvent(new Event('pointerdown'));
  vi.advanceTimersByTime(1);
  expect(offer.dialog.dataset.ready).toBe('');
  expect(tap()).toBe(false);
  offer.dialog.dispatchEvent(new Event('pointerdown'));
  expect(tap()).toBe(true);
  offer.close();
});

it('allows immediate non-pointer activation of a still offer', () => {
  const offer = open({ motion: 'off' });
  expect(offer.dialog.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail: 0 }))).toBe(true);
  offer.accept.click();
  expect(offer.onAccept).toHaveBeenCalledOnce();
});
