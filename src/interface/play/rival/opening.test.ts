import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../../game';
import { drama } from '../drama';
import './index';

const challenge = vi.hoisted(() => vi.fn<typeof import('./opening').challenge>());
vi.mock('./opening', () => ({ challenge }));
vi.mock('./seat', () => ({ sit: () => ({}) }));

afterEach(() => { drama.left(); vi.useRealTimers(); vi.unstubAllGlobals(); challenge.mockReset(); });

function start(quick = true, loading = false) {
  const host = { style: { visibility: loading ? 'hidden' : '' } };
  let reveal!: () => void;
  const table = Object.assign(new EventTarget(), {
    hasAttribute: (name: string) => quick && name === 'data-quick',
    isConnected: true, style: {}, dataset: {}, querySelector: (s: string) => s === '.play-board-host' ? host : null,
  });
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    documentElement: { dataset: {} }, querySelector: (s: string) => s === '.play-game' ? table : null,
  }));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('MutationObserver', class {
    constructor(check: () => void) { reveal = check; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('matchMedia', () => new EventTarget());
  const game = new Game('RNBQKBNR');
  drama.start(game, game.pos, 0, 'bot', false, false);
  return { game, ready() { host.style.visibility = ''; reveal(); } };
}

it.each(['pointerdown', 'keydown'])('lets the first %s reach the game before the opening code arrives', async event => {
  start();
  const play = vi.fn();
  window.addEventListener(event, play);
  expect(window.dispatchEvent(new Event(event, { cancelable: true }))).toBe(true);
  await vi.dynamicImportSettled();
  expect(play).toHaveBeenCalledOnce();
  expect(challenge).not.toHaveBeenCalled();
});

it('skips on a staged move and never opens again on a zero-move Continue', async () => {
  const { game } = start();
  await vi.dynamicImportSettled();
  const signal = challenge.mock.calls[0][2].signal;
  expect(signal.aborted).toBe(false);
  const before = game.pos, move = game.legal[0];
  game.play(move);
  drama.staged(game.context, before, move, game.pos);
  expect(signal.aborted).toBe(true);
  drama.left();
  start(false);
  await vi.dynamicImportSettled();
  expect(challenge).toHaveBeenCalledOnce();
});

it('counts the time for a cold opening from the first playable frame', async () => {
  vi.useFakeTimers();
  const { ready } = start(true, true);
  // Simulate a slow import while the renderer prepares the first frame.
  vi.advanceTimersByTime(950);
  ready();
  vi.advanceTimersByTime(280);
  await vi.dynamicImportSettled();
  const [, , controller, playable] = challenge.mock.calls[0];
  expect(await playable).toBe(950);
  expect(controller.signal.aborted).toBe(false);
});

it('drops an introduction that would start late on a playable board', async () => {
  vi.useFakeTimers();
  start();
  vi.advanceTimersByTime(500);
  await vi.dynamicImportSettled();
  expect(challenge).not.toHaveBeenCalled();
});
