import { afterEach, expect, it, vi } from 'vitest';
import { pointRule } from './point-rule';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('explains the square that a key reaches, not the one where the page puts the focus', () => {
  vi.useFakeTimers();
  class Node { hidden = false; className = ''; dataset: Record<string, string> = {}; append() {} setAttribute() {} replaceChildren() {} matches() { return true; } closest() { return this; } }
  vi.stubGlobal('HTMLElement', Node); vi.stubGlobal('Element', Node);
  vi.stubGlobal('document', { createElement: () => new Node(), documentElement: { hasAttribute: () => true } });
  const listeners: Record<string, (event: unknown) => void> = {}, squares = [new Node(), new Node()];
  squares.forEach((node, i) => { node.dataset.square = String(i); });
  const host = { dataset: { form: 'wide' }, isConnected: true, append() {}, contains: (node: unknown) => squares.includes(node as Node), addEventListener: (type: string, run: (event: unknown) => void) => { listeners[type] ??= run; } };
  const describe = vi.fn(() => null);
  pointRule(host as never, host as never, describe);
  listeners.focusin({ target: squares[0], relatedTarget: null });
  vi.advanceTimersByTime(200);
  expect(describe).not.toHaveBeenCalled();
  listeners.focusin({ target: squares[1], relatedTarget: squares[0] });
  vi.advanceTimersByTime(200);
  expect(describe).toHaveBeenCalledWith(1);
});
