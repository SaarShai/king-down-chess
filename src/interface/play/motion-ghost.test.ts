import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// The close of a help sheet slides a copy of the sheet down (motion.ts `sheetMotion`). The copy keeps the sheet's classes,
// so a CSS open animation on them (the paper fade) would run on it again. The copy must play no CSS animation.
const frames: ((t: number) => void)[] = [];
vi.mock('./fx', () => ({
  burst: () => {}, pulse: () => {}, sound: () => {}, reducedMotion: () => false, onFrame: () => ({ finish() {} }),
  Spring: class {}, ease: new Proxy({}, { get: () => (t: number) => t }),
  tween: (_ms: number, draw: (t: number) => void) => { frames.push(draw); return { finish() {} }; },
}));

const appended: unknown[] = [];
beforeAll(() => {
  const style = { setProperty() {} };
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('document', { documentElement: { style, dataset: {} }, addEventListener() {}, body: { append: (node: unknown) => appended.push(node) } });
});
afterAll(() => { vi.unstubAllGlobals(); });

it('the close copy of a sheet plays no CSS animation, and its opacity falls', async () => {
  const { sheetMotion } = await import('./motion');
  const ghost = { hidden: true, inert: false, dataset: { placement: 'bottom' } as Record<string, string>, style: {} as Record<string, string>, setAttribute() {}, removeAttribute() {}, remove() {} };
  const panel = { previousElementSibling: null, getBoundingClientRect: () => ({ left: 0, top: 400, width: 390, height: 300 }), cloneNode: () => ghost };
  sheetMotion(panel as unknown as HTMLElement, false);
  expect(appended).toEqual([ghost]);
  expect(ghost.style.animation).toBe('none');
  expect(frames).toHaveLength(1);
  const opacity = [0, .25, .5, 1].map(t => { frames[0](t); return Number(ghost.style.opacity); });
  expect(opacity).toEqual([1, .75, .5, 0]);
});
