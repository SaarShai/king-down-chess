import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { matchBeam } from './beam';

/** The few parts of a page that the beam asks for. */
class Node extends EventTarget {
  dataset: Record<string, string> = {}; children: Node[] = []; textContent = ''; className = ''; hidden = false; tabIndex = 0;
  style = { setProperty() {} };
  append(...parts: Node[]) { this.children.push(...parts); }
  remove() {}
  setAttribute() {} removeAttribute() {} toggleAttribute() {} setPointerCapture() {}
  hasAttribute() { return false; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, width: 100 }; }
}
afterEach(() => vi.unstubAllGlobals());

it('puts the present position back when the turn ends while the player looks back', () => {
  vi.stubGlobal('document', { createElement: () => new Node() });
  const game = new Game('RNBQKBNR');
  for (const [from, to] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3']]) game.play(game.legal.find(m => m.from === parseSq(from) && m.to === parseSq(to))!);
  let ready = true, board = game.pos;
  const home = vi.fn(() => { board = game.pos; });
  const beam = matchBeam(new Node() as unknown as HTMLElement, {
    game: () => game, ready: () => ready, describe: () => '', show: ({ position }) => { board = position; }, home, tap: () => false, tick() {}, reduced: () => true,
  });
  const fire = (type: string, clientX: number) => beam.element.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { isPrimary: true, button: 0, pointerId: 1, clientX }));
  fire('pointerdown', 100); fire('pointermove', 34);
  expect(board).not.toBe(game.pos);
  // The time of a quick turn is over, and the finger is still on the beam: the turn goes to the Bot.
  ready = false; beam.update();
  expect(board).toBe(game.pos);
  fire('pointermove', 20); fire('pointerup', 20);
  expect(board).toBe(game.pos); expect(home).toHaveBeenCalledOnce();
});

it('a tap names the last move and, until the first pull, says what the ball is for', () => {
  vi.useFakeTimers();
  const store = new Map<string, string>();
  vi.stubGlobal('document', { createElement: () => new Node() });
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
  const game = new Game('RNBQKBNR'), screen = new Node();
  for (const [from, to] of [['e2', 'e4'], ['e7', 'e5']]) game.play(game.legal.find(m => m.from === parseSq(from) && m.to === parseSq(to))!);
  let over = false;
  const beam = matchBeam(screen as unknown as HTMLElement, { game: () => game, ready: () => true, describe: () => 'Pawn e7 → e5', show() {}, home() {}, tap: () => !over, tick() {}, reduced: () => true });
  const fire = (type: string, clientX: number) => beam.element.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { isPrimary: true, button: 0, pointerId: 1, clientX }));
  const [when, what, how] = (beam.element as unknown as Node).children[1].children;
  fire('pointerdown', 100); fire('pointerup', 100);
  expect(screen.dataset.told).toBe('');
  expect([when.textContent, what.textContent, how.hidden]).toEqual(['Move 1', 'Pawn e7 → e5', false]);
  // The words go by themselves, and at once when the player presses something else.
  vi.advanceTimersByTime(4000); expect(screen.dataset.told).toBeUndefined();
  fire('pointerdown', 100); fire('pointerup', 100); screen.dispatchEvent(new Event('pointerdown'));
  expect(screen.dataset.told).toBeUndefined();
  // After a pull the player knows what the ball is for.
  fire('pointerdown', 100); fire('pointermove', 40); fire('pointerup', 40); fire('pointerdown', 100); fire('pointerup', 100);
  expect([screen.dataset.told, how.hidden]).toEqual(['', true]);
  // On a result the tap opens Review game and says nothing.
  screen.dispatchEvent(new Event('pointerdown')); over = true; fire('pointerdown', 100); fire('pointerup', 100);
  expect(screen.dataset.told).toBeUndefined();
  vi.useRealTimers();
});
