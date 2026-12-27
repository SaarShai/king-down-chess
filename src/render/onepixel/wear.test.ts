import { afterEach, expect, it, vi } from 'vitest';

const placed = vi.hoisted(() => vi.fn());
vi.mock('../../interface/play/board-cursor', () => ({ placePaperGrid: placed }));
vi.mock('./standard', () => ({ lower: () => {}, raise: () => {} }));
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); placed.mockReset(); });

/** The smallest match that `wear` reads: a board whose picture starts at `top`, with the squares that take a tap beside it. */
function match(top: number) {
  const frames: (() => void)[] = [], style = new Map<string, string>(), at = (name: string) => parseFloat(style.get(name) ?? '0');
  const any: object = new Proxy(() => {}, { get: (_t, key) => key === Symbol.toPrimitive ? () => 0 : any, set: () => true, apply: () => any });
  const canvas = { clientHeight: 635, getBoundingClientRect: () => { const x = 316 + at('--one-x'), y = top + at('--one-y'); return { x, y, width: 647, height: 635, bottom: y + 635 }; } };
  const grid = {}, dataset: Record<string, string> = {};
  const host = { clientHeight: 635, dataset, matches: (s: string) => s === '.play-board-host', closest: () => null, getAnimations: () => [], querySelector: () => canvas, parentElement: { querySelector: () => grid },
    style: { getPropertyValue: (k: string) => style.get(k) ?? '', setProperty: (k: string, v: string) => { style.set(k, v); }, removeProperty: (k: string) => { style.delete(k); } } };
  const game = { style: { getPropertyValue: () => '', setProperty: () => {} }, getAnimations: () => [], querySelectorAll: (s: string) => s.startsWith('.play-board-host') ? [host] : [] };
  const element = () => ({ getContext: () => any, toDataURL: () => '', style: {} });
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('document', { documentElement: { dataset: {} }, head: { appendChild: (node: unknown) => node }, fonts: new Set(), createElement: element, querySelector: () => game, querySelectorAll: () => [] });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '2', translate: 'none', position: 'absolute', left: '0px', top: '0px', marginTop: '0px', marginRight: '0px', marginBottom: '0px', marginLeft: '0px' }));
  vi.stubGlobal('Image', class { decode() { return new Promise(() => {}); } }); vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  return { grid, canvas, host, move: (y: number) => { top = y; }, next: () => { for (const run of frames.splice(0)) run(); } };
}

it('places the tap squares again each time that the board moves onto whole pixels, and only then', async () => {
  const m = match(47.4), tops: number[] = []; placed.mockImplementation(() => { tops.push(m.canvas.getBoundingClientRect().y); });
  const { wear } = await import('./wear');
  wear(1); m.next();
  expect(placed).toHaveBeenLastCalledWith(m.grid); expect(tops).toEqual([47]); // after the move, not before it
  wear(1); m.next(); expect(tops).toEqual([47]);
  m.move(47.6); wear(1); m.next(); expect(tops).toEqual([47, 48]);
  m.move(48); wear(1); m.next(); expect(tops).toEqual([47, 48, 48]); // the board stands well by itself now
  m.host.clientHeight = 831; m.move(47.4); wear(1); m.next(); expect(tops).toEqual([47, 48, 48]); // its picture still has the old size: the new fit places them
});
