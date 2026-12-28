import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Ask, HallName, Tell } from './halls.worker';

/** A page with just enough in it: one painting, a clock, and a worker that writes down what it is asked. */
const workers: FakeWorker[] = []; let heard: Record<string, () => void>, marks: Record<string, string>, page: { hidden: boolean }, layers: Set<object>, link: Record<string, unknown>;
class FakeWorker { asked: Ask[] = []; over = false; onmessage?: (event: { data: Tell }) => void; onerror?: unknown; constructor() { workers.push(this); } postMessage(what: Ask) { this.asked.push(what); } terminate() { this.over = true; } says(data: Tell) { this.onmessage?.({ data }); } get runs() { return this.asked.filter(a => a.run !== undefined).map(a => a.run); } }
const layer = () => { const set = new Set<string>(), me = { style: {}, dataset: {} as Record<string, string>, shown: () => set.has('data-on'), hasAttribute: (name: string) => set.has(name), removeAttribute: (name: string) => void set.delete(name), toggleAttribute: (name: string) => void set.add(name), transferControlToOffscreen: () => ({}), remove: () => void layers.delete(me) }; return me; };
const art = () => ({ after: (over: object) => void layers.add(over), getContext: () => ({ getImageData: () => ({ data: { buffer: new ArrayBuffer(4) } }), drawImage: () => {} }) }) as unknown as HTMLCanvasElement;
const open = async (name: HallName = 'frost') => (await import('./alive')).hallLife(name, true, art());
const shown = () => [...layers].some(l => (l as ReturnType<typeof layer>).shown());
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); workers.length = 0; heard = {}; marks = {}; layers = new Set(); link = {}; page = { hidden: false };
  const root = { dataset: marks, style: { getPropertyValue: () => '' }, getAttribute: (name: string) => marks[name.replace('data-', '')] ?? null };
  vi.stubGlobal('document', Object.assign(page, { documentElement: root, createElement: layer, addEventListener: (type: string, act: () => void) => { heard[type] = act; }, removeEventListener: (type: string) => { delete heard[type]; } }));
  vi.stubGlobal('Element', class { animate() {} }); vi.stubGlobal('HTMLCanvasElement', class { transferControlToOffscreen() {} }); vi.stubGlobal('OffscreenCanvas', class {}); vi.stubGlobal('Worker', FakeWorker); vi.stubGlobal('navigator', { connection: link });
  vi.stubGlobal('MutationObserver', class { constructor(act: () => void) { heard.marks = act; } observe() {} disconnect() { delete heard.marks; } }); vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('lets the still picture rest first, and shows the hall only when its first drawing is there', async () => {
  await open(); vi.advanceTimersByTime(600); expect(workers).toHaveLength(0); vi.advanceTimersByTime(200); expect(workers).toHaveLength(1); expect(shown()).toBe(false); workers[0].says({ ready: true }); expect(shown()).toBe(true);
});
it('starts when the player comes back to a tab that was hidden, and stands still while it is hidden', async () => {
  await open(); page.hidden = true; vi.advanceTimersByTime(1000); expect(workers).toHaveLength(0);
  page.hidden = false; heard.visibilitychange(); expect(workers).toHaveLength(1); workers[0].says({ ready: true });
  page.hidden = true; heard.visibilitychange(); page.hidden = false; heard.visibilitychange(); expect(workers[0].runs).toEqual([true, false, true]); expect(workers).toHaveLength(1);
});
it('never shows a hall that this device draws too slowly, and does not try that hall again', async () => {
  await open(); vi.advanceTimersByTime(800); workers[0].says({ failed: true, slow: true }); expect(workers[0].over).toBe(true); expect(layers.size).toBe(0);
  await open(); vi.advanceTimersByTime(800); expect(workers).toHaveLength(1); await open('flame'); vi.advanceTimersByTime(800); expect(workers).toHaveLength(2);
});
it('asks for nothing with reduced motion, on a slow line, for a player who saves data, or after he has left', async () => {
  marks.motion = 'reduce'; await open(); vi.advanceTimersByTime(800); marks.motion = ''; link.saveData = true; await open(); vi.advanceTimersByTime(800); link.saveData = false; link.effectiveType = '3g'; await open(); vi.advanceTimersByTime(800); link.effectiveType = '4g';
  (await open()).end(); vi.advanceTimersByTime(800); expect(workers).toHaveLength(0);
});
it('leaves nothing behind when he goes to the next king', async () => {
  const life = await open(); vi.advanceTimersByTime(800); workers[0].says({ ready: true }); life.end(); expect(workers[0].over).toBe(true); expect(layers.size).toBe(0); expect(Object.keys(heard)).toEqual([]);
});
