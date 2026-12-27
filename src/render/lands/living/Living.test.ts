import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Living } from './Living';

/** One element, as much of it as the place asks for. */
class Part {
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; marks = new Set<string>(); width = 718; height = 937; className = ''; ariaHidden = ''; previousElementSibling: unknown; parentElement = { querySelector: () => null }; removed = false;
  next?: Part;
  after(next: Part) { this.next = next; next.previousElementSibling = this; } remove() { this.removed = true; } hasAttribute(name: string) { return this.marks.has(name); } toggleAttribute(name: string, on: boolean) { if (on) this.marks.add(name); else this.marks.delete(name); }
  transferControlToOffscreen() { return {}; }
}
class Painter { static all: Painter[] = []; ended = false; onmessage?: (event: object) => void; onerror?: unknown; constructor() { Painter.all.push(this); } postMessage() {} terminate() { this.ended = true; } }
beforeEach(() => {
  vi.useFakeTimers(); Painter.all = []; vi.stubGlobal('window', globalThis); vi.stubGlobal('Worker', Painter); vi.stubGlobal('OffscreenCanvas', class {}); vi.stubGlobal('HTMLCanvasElement', Part);
  vi.stubGlobal('document', { hidden: false, createElement: () => new Part(), querySelector: () => null }); vi.stubGlobal('requestAnimationFrame', () => 1);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
/** The place moves on the table. */
async function moving() {
  const bare = vi.fn(), still = new Part(), place = new Living(still as unknown as HTMLCanvasElement, bare); place.want('frost', false);
  await vi.advanceTimersByTimeAsync(1500); await vi.waitFor(() => expect(Painter.all).toHaveLength(1)); Painter.all[0].onmessage!({ data: { ready: true } }); expect(bare).toHaveBeenLastCalledWith(true);
  return { place, bare, still };
}

it('keeps the moving layer over the same picture when the table changes size', async () => {
  const { place, still } = await moving(), movingLayer = still.next;
  Object.assign(still.style, { left: '0px', top: '-114px', width: '390px', height: '844px' });
  place.want('frost', false);
  expect(still.next).toBe(movingLayer);
  expect(movingLayer?.style).toEqual(still.style);
  expect(Painter.all).toHaveLength(1);
  place.drop();
});

it('stops the painter and its beat when the match is over, after the change to the still picture', async () => {
  const { place, bare } = await moving(); place.want(undefined, false); place.want(undefined, false); // the match says it again and again
  expect(Painter.all[0].ended).toBe(false); await vi.advanceTimersByTimeAsync(500);
  expect(Painter.all[0].ended).toBe(true); expect(bare).toHaveBeenLastCalledWith(false); expect(vi.getTimerCount()).toBe(0);
  const said = bare.mock.calls.length; place.want(undefined, false); expect(bare).toHaveBeenCalledTimes(said);
});
it('moves again in the next match, and goes on when the end was none', async () => {
  const { place } = await moving(); place.want(undefined, false); await vi.advanceTimersByTimeAsync(100); place.want('frost', false); await vi.advanceTimersByTimeAsync(2000);
  expect(Painter.all).toHaveLength(1); expect(Painter.all[0].ended).toBe(false);
  place.want(undefined, false); await vi.advanceTimersByTimeAsync(500); place.want('frost', false); await vi.advanceTimersByTimeAsync(2000); expect(Painter.all).toHaveLength(2); place.drop();
});
it('ends at once when the match is over before anybody has seen it', async () => {
  const place = new Living(new Part() as unknown as HTMLCanvasElement, () => {}); place.want('frost', false); await vi.advanceTimersByTimeAsync(600); place.want(undefined, false); expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(3000); expect(Painter.all).toHaveLength(0);
});
