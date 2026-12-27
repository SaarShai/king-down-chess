import { expect, it, vi } from 'vitest';
import { hitTwice, listenBoardPointer, pastTap } from './tap';

const at = (pointerType: string, clientX: number, clientY = 0) => ({ pointerType, clientX, clientY });

it('a mouse keeps the 6 px tap limit; a finger or a pen gets 12 px', () => {
  expect(pastTap(at('mouse', 0), at('mouse', 6))).toBe(false);
  expect(pastTap(at('mouse', 0), at('mouse', 7))).toBe(true);
  for (const type of ['touch', 'pen']) {
    expect(pastTap(at(type, 0), at(type, 9, 7))).toBe(false); // 11.4 px
    expect(pastTap(at(type, 0), at(type, 12))).toBe(false);
    expect(pastTap(at(type, 0), at(type, 13))).toBe(true);
  }
});

it('touch drag survives bubbling lostpointercapture from a child button but cancels when the board itself loses capture', () => {
  type Handler = (e: Record<string, unknown>) => void;
  const listeners = new Map<string, Set<Handler>>();
  const child = {};
  const board = {
    addEventListener(type: string, fn: Handler) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, set = new Set());
      set.add(fn);
    },
    removeEventListener(type: string, fn: Handler) { listeners.get(type)?.delete(fn); },
    setPointerCapture(id: number) {
      // Simulates browser implicit touch capture transfer from child button -> board element.
      emit('lostpointercapture', { pointerId: id, target: child });
    },
  };
  const emit = (type: string, e: Record<string, unknown>) => {
    for (const fn of listeners.get(type) ?? []) fn(e);
  };

  const log: string[] = [];
  const sub = listenBoardPointer(board as unknown as HTMLElement, {
    pick: e => (e.clientX < 50 ? 0 : 2),
    prepare: sq => ({
      start: () => { log.push(`start:${sq}`); return true; },
      move: to => { log.push(`move:${to}`); },
      finish: to => { log.push(`finish:${to}`); },
    }),
  });

  emit('pointerdown', { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: 10, clientY: 10 });
  emit('pointermove', { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 80, clientY: 10 });
  emit('pointerup', { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 80, clientY: 10, timeStamp: 100 });
  expect(log).toEqual(['start:0', 'move:2', 'finish:2']);

  // Direct lostpointercapture on the board element itself still cancels the drag.
  log.length = 0;
  emit('pointerdown', { pointerId: 8, pointerType: 'touch', isPrimary: true, button: 0, clientX: 10, clientY: 10 });
  emit('pointermove', { pointerId: 8, pointerType: 'touch', isPrimary: true, clientX: 80, clientY: 10 });
  emit('lostpointercapture', { pointerId: 8, target: board });
  expect(log).toEqual(['start:0', 'move:2', 'finish:null']);
  sub.dispose();
});

it.each(['blur', 'visibilitychange'])('%s cancels the drag once and ignores its late release', type => {
  const win = new EventTarget(), doc = Object.assign(new EventTarget(), { defaultView: win, hidden: false });
  const board = Object.assign(new EventTarget(), { ownerDocument: doc });
  const finish = vi.fn(), tap = vi.fn();
  const sub = listenBoardPointer(board as unknown as HTMLElement, {
    prepare: () => ({ start: () => true, move() {}, finish }), pick: () => 12, tap,
  });
  const pointer = (type: string, x: number) => board.dispatchEvent(Object.assign(new Event(type), {
    clientX: x, clientY: 0, pointerId: 1, pointerType: 'touch', isPrimary: true,
  }));
  pointer('pointerdown', 0); pointer('pointermove', 20);
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(sub.pressed()).toBe(true);
  doc.hidden = true;
  (type === 'blur' ? win : doc).dispatchEvent(new Event(type));
  pointer('pointerup', 20);
  expect(sub.pressed()).toBe(false);
  expect(finish.mock.calls).toEqual([[null]]);
  expect(tap).not.toHaveBeenCalled();
  sub.dispose();
});

it('a finger that slides and ends on the square where it began has tapped it; a mouse and a longer way have not', () => {
  const board = new EventTarget(), tap = vi.fn();
  const sub = listenBoardPointer(Object.assign(board, { ownerDocument: new EventTarget() }) as unknown as HTMLElement, { pick: e => Math.floor(e.clientX / 40), tap });
  const go = (from: number, to: number, pointerType = 'touch') => {
    for (const [type, x] of [['pointerdown', from], ['pointermove', to], ['pointerup', to]] as const) {
      board.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: 0, pointerId: 1, pointerType, isPrimary: true, buttons: 1 }));
    }
    return tap.mock.calls.splice(0).length;
  };
  expect(go(4, 20)).toBe(1);           // 16 px on one square
  expect(go(30, 46)).toBe(0);          // 16 px, but on the next square: never a guess
  expect(go(4, 32)).toBe(0);           // 28 px is a drag
  expect(go(4, 20, 'mouse')).toBe(0);  // a mouse does not shake
  sub.dispose();
});

it('a second hit on the same square within a third of a second does not count; a later one and another square do', () => {
  let now = 0; const again = hitTwice(() => now);
  expect(again(12)).toBe(false);
  now = 200; expect(again(12)).toBe(true);
  now = 300; expect(again(20)).toBe(false);
  now = 700; expect(again(20)).toBe(false);
  // Undo between two quick taps on one square: the second tap is the same move again.
  now = 800; again(-1); now = 900; expect(again(20)).toBe(false);
});
