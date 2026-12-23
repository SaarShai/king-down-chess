import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openCrownOffer, type CrownOfferOptions } from './offer';
import { gesture, offerPortrait } from './offer-portrait';

vi.mock('./offer-portrait', async original => ({
  ...await original<typeof import('./offer-portrait')>(),
  offerPortrait: vi.fn(() => ({ ready: () => true, draw: vi.fn(), dispose: vi.fn() })),
}));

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
  expect(offer.onAccept.mock.calls).toEqual([['The Shadow King gave up his crown.']]);
  expect(offer.onDecline).not.toHaveBeenCalled();
  expect(offer.pixelPose).not.toHaveBeenCalled();
  expect(active).toBe(document.body);
});

it('restores a pending Pixel choice and returns the pose on Escape within 800 ms', () => {
  const offer = open({ mode: 'pixel', side: 0, name: 'Spirit King' });
  offer.restore(); offer.restore();
  expect(offerPortrait).toHaveBeenCalledWith(expect.anything(), 'Spirit', 0, true);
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

it.each(['symbols', 'off', 'reduce'] as const)('starts at the choice for %s and has no exit delay', setting => {
  media.matches = setting === 'reduce';
  const symbols = setting === 'symbols';
  const offer = open({ mode: symbols ? 'symbols' : 'pixel', motion: setting === 'off' ? 'off' : 'normal' });
  expect(offer.dialog.dataset.phase).toBe('hold');
  expect(offerPortrait).toHaveBeenCalledTimes(symbols ? 0 : 1);
  expect(offer.pixelPose.mock.calls.flat()).toEqual(symbols ? [] : ['hold']);
  offer.decline.click();
  expect(offer.onDecline).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
