import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { canCut, playsCloseUp } from './finale';

it('warms the ending when a player leaves Symbols or enables motion on a live puzzle', () => {
  const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
  const start = main.indexOf('function setMotion() {');
  const game = {}, preparePuzzleEnd = vi.fn(), noop = () => {};
  const table = {
    motion: 'normal', pieceView: 'symbols', gauntletPrompt: 'Mate in one.', ended: false, boardDrawn: true,
    matchMedia: () => ({ matches: false }), setInterfaceMotion: noop, setFxMotion: noop, reducedMotion: () => false,
    screen: undefined, board: { setMotion: noop }, boardReplay: { cancel: noop }, game, preparePuzzleEnd,
  };
  const change = runInNewContext(main.slice(start, main.indexOf('\n}\n', start) + 2) + '\nsetMotion', table);
  change();
  table.pieceView = 'figures'; table.motion = 'off'; change();
  expect(preparePuzzleEnd).not.toHaveBeenCalled();
  table.motion = 'normal'; change();
  expect(preparePuzzleEnd).toHaveBeenCalledExactlyOnceWith(game);
  table.ended = true; change();
  table.ended = false; table.gauntletPrompt = ''; change();
  expect(preparePuzzleEnd).toHaveBeenCalledTimes(1);
});

it('keeps painted endings on the stone board and the short finish after a Pixel fallback', () => {
  expect(playsCloseUp('papercraft', 'figures', false)).toBe(true);
  expect(playsCloseUp('pixel', 'figures', false)).toBe(false);
  expect(playsCloseUp(undefined, 'figures', false)).toBe(true);
  expect(playsCloseUp('papercraft', 'symbols', false)).toBe(false);
  expect(playsCloseUp('papercraft', 'figures', true)).toBe(false);
});

it('uses the match close-up only with the actual losing King and his loose crown ready', () => {
  const ready = new Set(['/ui/crown/coronet.webp', '/ui/crown/bow-shadow-b.webp']);
  const cut = (dark: boolean) => canCut({ king: 'Shadow', dark }, url => ready.has(url));
  expect(cut(true)).toBe(true);
  expect(cut(false)).toBe(false);
  expect(canCut({ king: 'Frost', dark: true }, url => ready.has(url))).toBe(false);
  ready.delete('/ui/crown/coronet.webp');
  expect(cut(true)).toBe(false);
});
