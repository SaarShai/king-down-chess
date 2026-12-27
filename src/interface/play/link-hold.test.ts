import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { afterSheets } from './link-hold';
import { clearTry, noteTry } from '../finish/route';

let open = true;
beforeEach(() => { vi.useFakeTimers(); open = true; vi.stubGlobal('document', { querySelector: () => open ? {} : null }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const now = (run: () => void) => run();

it('waits for the last of two sheets, then runs once', () => {
  const ready = vi.fn();
  afterSheets(now, ready);
  vi.advanceTimersByTime(1000); expect(ready).not.toHaveBeenCalled();
  open = false; vi.advanceTimersByTime(250); // Settings closes, and Sign in opens after one Back.
  open = true; vi.advanceTimersByTime(1000); expect(ready).not.toHaveBeenCalled();
  open = false; vi.advanceTimersByTime(5000); expect(ready).toHaveBeenCalledOnce();
});

it('does not run after a stop, nor while a Back is pending', () => {
  const ready = vi.fn(), queue: (() => void)[] = [];
  open = false;
  const stop = afterSheets(run => { queue.push(run); }, ready);
  vi.advanceTimersByTime(2000); expect(ready).not.toHaveBeenCalled();
  stop();
  for (const run of queue) run();
  expect(ready).not.toHaveBeenCalled();
});

it('names the open scene in the address and removes only that', () => {
  const location = new URL('https://kingdown.test/?try=Archer&board=pixel#game');
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { state: { shell: 1 }, replaceState: vi.fn((_state: unknown, _title: string, url: URL) => { location.href = url.href; }) });
  noteTry('archer'); expect(history.replaceState).not.toHaveBeenCalled();
  noteTry('beast'); expect(location.href).toBe('https://kingdown.test/?try=beast&board=pixel#game');
  clearTry(); expect(location.href).toBe('https://kingdown.test/?board=pixel#game');
  clearTry(); expect(history.replaceState).toHaveBeenCalledTimes(2);
});
