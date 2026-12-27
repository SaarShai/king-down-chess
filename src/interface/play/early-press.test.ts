import { beforeEach, describe, expect, it, vi } from 'vitest';
import { earlyPress } from './early-press';

type Heard = (e: unknown) => void;
/** One node of the page. `send` gives an event to its listeners. */
function node() {
  const heard = new Map<string, Set<Heard>>();
  return {
    addEventListener(type: string, run: Heard, o?: { signal?: AbortSignal }) { const all = heard.get(type) ?? new Set<Heard>(); heard.set(type, all.add(run)); o?.signal?.addEventListener('abort', () => all.delete(run)); },
    removeEventListener(type: string, run: Heard) { heard.get(type)?.delete(run); },
    send(type: string, target: unknown = null) { for (const run of [...heard.get(type) ?? []]) run({ type, pointerId: 1, clientX: 5, clientY: 5, target }); },
  };
}
/** `page.under`: what the player sees under his finger now. */
function slowPhone() {
  const wood = { closest: () => null };
  const button = { ...node(), isConnected: true, click: vi.fn(), contains: (n: unknown) => n === button, closest: () => button };
  const page = { ...node(), under: button as object, elementFromPoint: () => page.under };
  const screen = { ...node(), ownerDocument: page };
  return { wood, button, page, screen, watch: () => earlyPress(screen as unknown as HTMLElement) };
}

describe('a press that comes before the buttons of the turn', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  it('goes to the button that this press brought under the finger', () => {
    const { wood, button, page, screen, watch } = slowPhone(); watch();
    screen.send('pointerdown', wood); page.send('pointerup', wood); vi.runAllTimers();
    expect(button.click).toHaveBeenCalledTimes(1);
  });
  it('does not press twice when the browser gives the finger its own click', () => {
    const { wood, button, page, screen, watch } = slowPhone(); watch();
    screen.send('pointerdown', wood); page.send('pointerup', wood); button.send('click', button); vi.runAllTimers();
    expect(button.click).not.toHaveBeenCalled();
  });
  it('leaves a press alone that is already on the button, that slides away, or that is cancelled', () => {
    const { wood, button, page, screen, watch } = slowPhone(); watch();
    screen.send('pointerdown', button); page.send('pointerup', button); vi.runAllTimers();
    screen.send('pointerdown', wood); page.under = wood; page.send('pointerup', wood); vi.runAllTimers();
    page.under = button; screen.send('pointerdown', wood); page.send('pointercancel', wood); page.send('pointerup', wood); vi.runAllTimers();
    expect(button.click).not.toHaveBeenCalled();
  });
  it('ends when the buttons are drawn: a later press is the browser’s own', () => {
    const { wood, button, page, screen, watch } = slowPhone(); watch()(); vi.runAllTimers();
    screen.send('pointerdown', wood); page.send('pointerup', wood); vi.runAllTimers();
    expect(button.click).not.toHaveBeenCalled();
  });
});
