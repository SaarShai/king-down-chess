import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { contrast } from '../../render/contrast';
import { CURSOR_SQUARE, installBoardCursor, squareQuad, STILL_FRAMES, type ScreenOf } from './board-cursor';
import { initPaperSkin } from './paper-skin';

// A flat board seen from White: a1 at the bottom left, 50 px squares, square centres at 25 + 50 n.
const flat: ScreenOf = square => ({ x: 25 + (square & 7) * 50, y: 375 - (square >> 3) * 50 });
// A tilted board: the far ranks are narrower and closer together, as the papercraft camera draws them.
const tilted: ScreenOf = square => { const f = square & 7, r = square >> 3, k = 1 - r * .05; return { x: 200 + (f - 3.5) * 50 * k, y: 400 - r * 45 + r * r }; };
const round = (points: { x: number; y: number }[]) => points.map(p => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);

describe('squareQuad', () => {
  it('gives the four corners of a square half a step from its centre', () => {
    expect(round(squareQuad(28, flat))).toEqual([[200, 250], [250, 250], [250, 200], [200, 200]]); // e4
  });
  it('mirrors the inner step at each edge and corner of the board', () => {
    expect(round(squareQuad(0, flat))).toEqual([[0, 400], [50, 400], [50, 350], [0, 350]]); // a1
    expect(round(squareQuad(63, flat))).toEqual([[350, 50], [400, 50], [400, 0], [350, 0]]); // h8
  });
  it('follows the perspective: a far square is narrower than a near one', () => {
    const width = (q: { x: number }[]) => q[1].x - q[0].x;
    expect(width(squareQuad(60, tilted))).toBeLessThan(width(squareQuad(4, tilted)));
  });
});

// The smallest DOM that the cursor uses: one board, one square, a document with focus events and frames.
function fakeBoard() {
  const attrs = (el: { attrs: Map<string, string> }) => ({
    setAttribute: (k: string, v: string) => { el.attrs.set(k, v); },
    getAttribute: (k: string) => el.attrs.get(k) ?? null,
    removeAttribute: (k: string) => { el.attrs.delete(k); },
    hasAttribute: (k: string) => el.attrs.has(k),
  });
  const node = () => { const el = { attrs: new Map<string, string>() }; return Object.assign(el, attrs(el)); };
  const polygons = [node(), node()];
  let made = 0;
  const layer = Object.assign(node(), { firstElementChild: polygons[0], append: () => {}, querySelectorAll: () => polygons });
  let mounted: typeof layer | null = null;
  const board = { getBoundingClientRect: () => ({ left: 10, top: 20 }), querySelector: () => mounted, append: (l: typeof layer) => { mounted = l; } };
  let visible = true;
  const cell = { dataset: { square: '12' }, isConnected: true, closest: () => board, matches: (s: string) => s === CURSOR_SQUARE && visible };
  const listeners = new Map<string, (e: Event) => void>();
  const frames: (() => void)[] = [];
  const doc = {
    createElementNS: (_ns: string, tag: string) => tag === 'svg' ? layer : polygons[made++] ?? node(),
    addEventListener: (type: string, fn: (e: Event) => void) => { listeners.set(type, fn); },
    removeEventListener: (type: string) => { listeners.delete(type); },
    defaultView: { requestAnimationFrame: (fn: () => void) => frames.push(fn), cancelAnimationFrame: () => {} },
  };
  const fire = (type: string, target: unknown = cell) => listeners.get(type)?.({ target } as unknown as Event);
  return { doc: doc as unknown as Document, layer, listeners, frames, fire, cell, keyboard: (on: boolean) => { visible = on; } };
}

describe('installBoardCursor', () => {
  it('draws the focused square at its projected corners, relative to the board, only for keyboard focus', () => {
    const t = fakeBoard();
    const remove = installBoardCursor(t.doc, () => flat);
    t.fire('focusin');
    // e2 (square 12) on the flat board: x 200..250, y 300..350, less the board origin (10, 20).
    expect(t.layer.getAttribute('aria-hidden')).toBe('true');
    expect(t.layer.hasAttribute('hidden')).toBe(false);
    expect(t.layer.firstElementChild.getAttribute('points')).toBe('190.0,330.0 240.0,330.0 240.0,280.0 190.0,280.0');
    t.fire('focusout');
    expect(t.layer.hasAttribute('hidden')).toBe(true);
    // A pointer focus (no :focus-visible) shows nothing.
    t.keyboard(false); t.fire('focusin');
    expect(t.layer.hasAttribute('hidden')).toBe(true);
    remove();
    expect(t.listeners.size).toBe(0);
  });

  it('follows the camera each frame while the cursor shows, and stops when focus leaves', () => {
    const t = fakeBoard();
    let shift = 0;
    installBoardCursor(t.doc, () => square => { const p = flat(square); return { x: p.x + shift, y: p.y }; });
    t.fire('focusin');
    expect(t.frames).toHaveLength(1);
    shift = 5; t.frames.shift()!();
    expect(t.layer.firstElementChild.getAttribute('points')).toBe('195.0,330.0 245.0,330.0 245.0,280.0 195.0,280.0');
    t.fire('focusout'); t.frames.shift()?.();
    expect(t.frames).toHaveLength(0);
  });

  it('stops asking for frames when the camera rests, and follows again on a key press', () => {
    const t = fakeBoard();
    installBoardCursor(t.doc, () => flat);
    t.fire('focusin');
    let ran = 0;
    while (t.frames.length && ran < 100) { t.frames.shift()!(); ran++; }
    // the corners stay the same: STILL_FRAMES frames, then no frame at rest
    expect(ran).toBe(STILL_FRAMES);
    expect(t.frames).toHaveLength(0);
    t.listeners.get('keydown')!({} as Event);
    expect(t.frames.length).toBeGreaterThan(0);
  });

  it('updates after a late camera fit, then releases the board on blur', () => {
    const t = fakeBoard();
    let shift = 0, watching = false, resize = () => {};
    Object.assign(t.doc.defaultView!, { ResizeObserver: class {
      constructor(callback: () => void) { resize = callback; }
      observe() { watching = true; }
      disconnect() { watching = false; }
    } });
    const remove = installBoardCursor(t.doc, () => square => ({ ...flat(square), x: flat(square).x + shift }));
    t.fire('focusin');
    for (let frame = 0; frame < 30; frame++) t.frames.shift()?.();
    expect(t.frames).toHaveLength(0);
    expect(watching).toBe(true);
    shift = -20; resize();
    expect(t.layer.firstElementChild.getAttribute('points')).toBe('170.0,330.0 220.0,330.0 220.0,280.0 170.0,280.0');
    t.fire('focusout');
    expect(watching).toBe(false);
    remove();
  });

  it('hides when the board has no projection (the painted board, or a board that went away)', () => {
    const t = fakeBoard();
    installBoardCursor(t.doc, () => undefined);
    t.fire('focusin');
    expect(t.frames).toHaveLength(0);
  });

  it('starts with the paper skin and stops with it', () => {
    const added = vi.fn(), removed = vi.fn();
    const ownerDocument = { addEventListener: added, removeEventListener: removed, createElement: () => ({}), defaultView: null };
    const skin = initPaperSkin({ enabled: true, root: { dataset: {}, style: { setProperty() {}, removeProperty() {} }, ownerDocument } as unknown as HTMLElement });
    expect(added.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['focusin', 'focusout']));
    skin.dispose();
    expect(removed.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['focusin', 'focusout']));
  });
});

describe('papercraft contrast fixes', () => {
  const css = (name: string) => readFileSync(`src/interface/play/${name}`, 'utf8');
  it('styles the cursor layer: no pointer events, hidden when not in use, a dashed ink line on a vellum halo', () => {
    const hud = css('paper-skin-hud.css');
    expect(hud).toMatch(/\.play-key-cursor \{[^}]*pointer-events: none/);
    expect(hud).toMatch(/\.play-key-cursor\[hidden\] \{\s*display: none/);
    expect(hud).toMatch(/polygon:last-child \{[^}]*stroke: var\(--kd-ink\)[^}]*stroke-dasharray/);
  });
  it('keeps the other cards and names at full contrast while the armed card stands apart', () => {
    const hand = css('reading-b.css');
    expect(hand).toContain(".play-card:has(~ [aria-pressed='true']) { translate: -3px; }");
    expect(hand).toContain("[aria-pressed='true'] ~ .play-card { translate: 3px; }");
    expect(hand).not.toMatch(/\.play-hand:has\(\[aria-pressed='true'\]\)[^{]*\.play-card[^{}]*\{[^}]*opacity:/);
  });
  it('gives the guide diagram coordinates on a dark cell at least 4.5:1', () => {
    const screens = css('paper-skin-screens.css');
    const cell = screens.match(/\.learn-cell-dark \{\s*background: (#[0-9a-f]{6});/)![1];
    const ink = screens.match(/\.learn-cell-dark \.learn-coordinate \{\s*color: (#[0-9a-f]{6});/)![1];
    expect(contrast(ink, cell)).toBeGreaterThanOrEqual(4.5);
  });
});
