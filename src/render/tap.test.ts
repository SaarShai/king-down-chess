import { expect, it } from 'vitest';
import { listenBoardPointer, pastTap } from './tap';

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
