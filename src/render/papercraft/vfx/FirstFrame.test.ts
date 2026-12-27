import { afterEach, expect, it, vi } from 'vitest';
import { afterStrikeFrame } from './FirstFrame';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function schedule() {
  vi.useFakeTimers();
  const page = new EventTarget() as Document, paint = vi.fn();
  let draw = () => {};
  vi.stubGlobal('requestAnimationFrame',(run: () => void) => { draw = run; return 3; });
  vi.stubGlobal('cancelAnimationFrame',() => { draw = () => {}; });
  const guide = {style:{opacity:''}};
  afterStrikeFrame({ ownerDocument:page, querySelector: () => guide } as unknown as HTMLElement,paint);
  return { page, paint, guide, frame: () => draw() };
}

it('keeps panel work out of pointerup and the first board frame', () => {
  const { paint, frame, guide } = schedule();
  expect(guide.style.opacity).toBe('0');
  expect(paint).not.toHaveBeenCalled();
  frame();
  expect(paint).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(guide.style.opacity).toBe('');
  expect(paint).toHaveBeenCalledOnce();
});

it.each(['pointerdown','keydown','visibilitychange'])('updates before %s and retires the queued paint', event => {
  for (const early of [true,false]) {
    const { page, paint, frame } = schedule();
    if (!early) frame();
    page.dispatchEvent(new Event(event));
    expect(paint).toHaveBeenCalledOnce();
    if (early) frame();
    vi.runAllTimers();
    expect(paint).toHaveBeenCalledOnce();
  }
});
