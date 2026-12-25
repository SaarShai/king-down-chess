import { afterEach, expect, it, vi } from 'vitest';
import { watchPieceHold } from './piece-hold';

afterEach(() => vi.unstubAllGlobals());

function gesture() {
  class Element extends EventTarget {
    isConnected = true;
    contains(node: unknown) { return node === this; }
  }
  const board = new Element(), frames: FrameRequestCallback[] = [], guide = vi.fn();
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  const picked = watchPieceHold(board as unknown as HTMLElement, () => guide);
  const fire = (type: string, timeStamp: number, extra = {}) => {
    const event = new Event(type, { cancelable: true });
    for (const [name, value] of Object.entries({ button: 0, isPrimary: true, pointerType: 'touch', pointerId: 1,
      clientX: 10, clientY: 10, detail: 1, timeStamp, ...extra })) Object.defineProperty(event, name, { value });
    return board.dispatchEvent(event);
  };
  return { board, fire, guide, picked, paint: () => frames.splice(0).forEach(show => show(750)) };
}

it('defers the Guide until release, uses the square under the figure and consumes only this touch', () => {
  const { fire, guide, picked, paint } = gesture();
  fire('pointerdown', 0);
  expect(fire('contextmenu', 480)).toBe(false);
  fire('pointerup', 500);
  expect(picked(61)).toBe(true);
  expect(fire('click', 501)).toBe(false);
  expect(guide).not.toHaveBeenCalled();
  paint();
  expect(guide).toHaveBeenCalledExactlyOnceWith(61);
  expect(fire('click', 760, { detail: 0 })).toBe(true);
  expect(picked(12)).toBe(false);
});

it('also opens when the browser omits click, and preserves keyboard input and the next tap', () => {
  const { fire, guide, paint } = gesture();
  fire('pointerdown', 0);
  fire('pointerup', 710);
  paint();
  expect(guide).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(fire('click', 760, { detail: 0 })).toBe(true);
  fire('pointerdown', 800);
  fire('pointerup', 870);
  expect(fire('click', 880)).toBe(true);
});

it.each(['short', 'drag', 'cancel', 'other finger', 'mouse menu'])('leaves %s to the board or browser', kind => {
  const { fire, guide, picked, paint } = gesture();
  fire('pointerdown', 0, kind === 'mouse menu' ? { button: 2, pointerType: 'mouse' } : {});
  if (kind === 'drag') fire('pointermove', 620, { clientY: 40 });
  if (kind === 'cancel') fire('pointercancel', 680);
  if (kind === 'mouse menu') expect(fire('contextmenu', 650)).toBe(true);
  fire('pointerup', kind === 'short' ? 499 : 690, kind === 'other finger' ? { pointerId: 2 } : {});
  expect(picked(8)).toBe(false);
  expect(fire('click', 691)).toBe(true);
  paint();
  expect(guide).not.toHaveBeenCalled();
});

it('does not open the Guide after leaving a game', () => {
  const { board, fire, guide, paint } = gesture();
  fire('pointerdown', 0);
  fire('pointerup', 650);
  board.isConnected = false;
  paint();
  expect(guide).not.toHaveBeenCalled();
});
