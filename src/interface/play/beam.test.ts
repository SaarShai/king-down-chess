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
    game: () => game, ready: () => ready, describe: () => '', show: ({ position }) => { board = position; }, home, tap() {}, tick() {}, reduced: () => true,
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
