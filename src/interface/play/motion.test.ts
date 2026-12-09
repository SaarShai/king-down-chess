import { afterEach, expect, it, vi } from 'vitest';

const motion = vi.hoisted(() => ({ reduced: false }));
const tween = vi.hoisted(() => vi.fn((_ms: number, draw: (t: number) => void, options: { done?: () => void }) => ({
  draw, cancel: vi.fn(), finish: () => { draw(1); options.done?.(); },
})));
vi.mock('./fx', () => ({ tween, pulse: vi.fn(), sound: vi.fn(), ease: {}, reducedMotion: () => motion.reduced }));
afterEach(() => { vi.unstubAllGlobals(); tween.mockClear(); });

async function open(reduced = false) {
  vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } }, addEventListener() {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '120ms' }));
  vi.stubGlobal('HTMLElement', class {});
  motion.reduced = reduced;
  const { sheetMotion } = await import('./motion');
  const handle = { style: {}, closest: () => null, setPointerCapture() {}, hasPointerCapture: () => true, releasePointerCapture() {} } as unknown as HTMLElement;
  const panel = { style: { translate: '' }, querySelector: () => handle } as unknown as HTMLElement;
  const close = vi.fn();
  sheetMotion(panel, true, close);
  function send(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'lostpointercapture', id: number, y: number) {
    handle[`on${type}`]?.call(handle, { type, target: handle, pointerId: id, clientY: y, isPrimary: true, button: 0 } as unknown as PointerEvent);
  }
  return { panel, close, send };
}

it.each(['pointercancel', 'lostpointercapture'] as const)('%s settles a long pull and a new grab takes over at its current offset', async interrupt => {
  const { panel, close, send } = await open();
  send('pointerdown', 1, 0); send('pointermove', 1, 100);
  send('pointerup', 2, 120); send('pointermove', 2, 150);
  expect(panel.style.translate).toBe('0 100px');
  send(interrupt, 1, 100); send('pointerup', 1, 100);
  expect(close).not.toHaveBeenCalled();
  const returning = tween.mock.results.at(-1)!.value;
  returning.draw(.5);
  send('pointerdown', 3, 60); send('pointermove', 3, 70);
  expect(returning.cancel).toHaveBeenCalledOnce();
  expect(panel.style.translate).toBe('0 60px');
  send('pointerup', 3, 70);
  tween.mock.results.at(-1)!.value.finish();
  expect(panel.style.translate).toBe('');
  expect(close).not.toHaveBeenCalled();
});

it.each([true, false])('only the owning release dismisses a swipe (reduced motion %s)', async reduced => {
  const { panel, close, send } = await open(reduced);
  send('pointerdown', 1, 10); send('pointermove', 1, 100);
  if (reduced) expect(panel.style.translate).toBe('');
  send('pointerup', 2, 140); expect(close).not.toHaveBeenCalled();
  send('pointerup', 1, 100); send('lostpointercapture', 1, 100);
  expect(close).toHaveBeenCalledOnce();
});
