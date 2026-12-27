import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { quietResult } from './crest';
import { reducedMotion } from '../play/fx';

vi.mock('../play/fx', () => ({ reducedMotion: vi.fn(() => false) }));

class ElementStub extends EventTarget {
  dataset: Record<string, string> = {};
  style = {};
  classList = { add() {} };
  isConnected = true;
  textContent = 'Draw';
  offsetWidth = 210;
  className = '';
  children: ElementStub[] = [];
  replaceChildren(...children: ElementStub[]) { this.children = children; }
  append(...children: ElementStub[]) { this.children.push(...children); }
  remove() { this.isConnected = false; }
  setAttribute() {}
  querySelector() { return this; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { width: 400, height: 460, left: 0, top: 0 }; }
  cloneNode() { return new ElementStub(); }
  animate() {}
}

let decode = vi.fn(() => Promise.resolve());
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }));
  vi.stubGlobal('matchMedia', () => new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { createElement: () => new ElementStub() }));
  vi.stubGlobal('Image', class extends ElementStub { decode = decode; });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(reducedMotion).mockReturnValue(false);
  decode = vi.fn(() => Promise.resolve());
});

function start(kind: 'draw' | 'resign', fresh = true, fast = false) {
  const screen = new ElementStub(), card = new ElementStub();
  const host = screen as unknown as HTMLElement;
  quietResult(host, host, card as unknown as HTMLElement, kind, fresh, fast);
  return { screen, card };
}

it.each(['draw', 'resign'] as const)('keeps the %s short and brings the same emblem to rest', async kind => {
  const { screen, card } = start(kind);
  await vi.dynamicImportSettled();
  expect(card.dataset.crest).toBe(kind === 'draw' ? 'accord' : 'yielded');
  const overlay = screen.children[0];
  expect(overlay.dataset.quiet).toBe(kind);
  expect(card.dataset.presenting).toBeDefined();
  vi.advanceTimersByTime(1300);
  expect(overlay.dataset.settling).toBeDefined();
  vi.advanceTimersByTime(400);
  expect(overlay.isConnected).toBe(false);
  expect(card.dataset.presenting).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it('allows Rematch to act on the very tap that ends the landing', async () => {
  const { screen, card } = start('resign', true, true);
  await vi.dynamicImportSettled();
  vi.advanceTimersByTime(850);
  const act = vi.fn();
  screen.addEventListener('click', act);
  expect(screen.dispatchEvent(new Event('click', { cancelable: true }))).toBe(true);
  expect(act).toHaveBeenCalledOnce();
  expect(card.dataset.presenting).toBeUndefined();
  expect(screen.children[0].isConnected).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a single still for a restored result and for reduced motion', () => {
  expect(start('draw', false).card.dataset.crest).toBe('accord');
  vi.mocked(reducedMotion).mockReturnValue(true);
  expect(start('resign').card.dataset.crest).toBe('yielded');
  expect(decode).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('never starts a late presentation after a tap or slow paint', async () => {
  let resolve!: () => void;
  const wait = new Promise<void>(done => { resolve = done; });
  decode.mockReturnValue(wait);
  const a = start('resign'), b = start('draw');
  a.screen.dispatchEvent(new Event('click'));
  expect(a.card.dataset.presenting).toBeUndefined();
  vi.advanceTimersByTime(500);
  expect(b.card.dataset.presenting).toBeUndefined();
  resolve();
  await vi.dynamicImportSettled();
  expect(a.screen.children).toHaveLength(0);
  expect(b.screen.children).toHaveLength(0);
});
