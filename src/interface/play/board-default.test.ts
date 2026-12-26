import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { BOARD_STYLE_KEY, storedBoardStyle } from './saved';

const items = new Map<string, string>();
let refuse = false;
vi.stubGlobal('localStorage', {
  getItem: (key: string) => { if (refuse) throw new DOMException('denied', 'SecurityError'); return items.get(key) ?? null; },
  setItem: (key: string, value: string) => { items.set(key, value); },
});
afterEach(() => { items.clear(); refuse = false; });

it('shows Pixel to a player with no stored board style (owner, 24 December)', () => {
  expect(storedBoardStyle()).toBe('pixel');
  localStorage.setItem(BOARD_STYLE_KEY, 'something-old');
  expect(storedBoardStyle()).toBe('pixel');
});

it('shows Pixel to a player who chose Paper or Painted before, and leaves the old choice stored (owner, 26 December)', () => {
  for (const style of ['paper', 'classic', 'pixel'] as const) {
    localStorage.setItem(BOARD_STYLE_KEY, style);
    expect(storedBoardStyle()).toBe('pixel');
    expect(localStorage.getItem(BOARD_STYLE_KEY)).toBe(style);
  }
});

it('shows Pixel when storage refuses (private mode)', () => {
  refuse = true;
  expect(storedBoardStyle()).toBe('pixel');
});

/** The script of next.html that runs before the first paint, run with the given storage, address and browser. */
function firstPaint(stored: string | null, search = '', webgl2 = true, failed = false) {
  const script = /\(function \(\) \{\n\s+var root = document\.documentElement, board = null[\s\S]*?\}\)\(\);/.exec(readFileSync('next.html', 'utf8'))![0];
  const attributes = new Map<string, string>();
  const root = { setAttribute: (name: string, value: string) => attributes.set(name, value), removeAttribute: (name: string) => attributes.delete(name) };
  const store = (value: string | null) => ({ getItem: () => value });
  new Function('document', 'localStorage', 'sessionStorage', 'location', 'WebGL2RenderingContext', 'setTimeout', script)(
    { documentElement: root, querySelector: () => null }, store(stored), store(failed ? '1' : null), { search }, webgl2 ? function WebGL2() {} : undefined, () => 0);
  return attributes.has('data-skin') ? attributes.get('data-board-style') : 'painted';
}

it('gives every player the page of Pixel before the first paint, whatever is stored, also without WebGL2', () => {
  for (const stored of [null, 'pixel', 'paper', 'classic']) {
    expect(firstPaint(stored)).toBe('pixel');
    expect(firstPaint(stored, '', false)).toBe('pixel');
    expect(firstPaint(stored, '', true, true)).toBe('pixel');
    expect(firstPaint(stored, '?board=painted')).toBe('painted');
    expect(firstPaint(stored, '?board=classic')).toBe('painted');
    expect(firstPaint(stored, '?board=paper')).toBe('paper');
  }
});
