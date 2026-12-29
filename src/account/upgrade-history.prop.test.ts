import { expect, it, vi } from 'vitest';
import { memoryStorage } from '../interface/people/fake-server';
import { localAccess } from './local';

// Old builds kept the game's time in a separate record, with the fields in key order.
const game = { black: 'human', moves: ['e2-e4', 'e7-e5'], white: 'human' };
it.each(['empty', 'current', 'legacy', 'recovering'])('upgrades only a matching undated game, once (%s)', format => {
  for (const stamp of format === 'current' ? [0, 600, 1000] : [0]) for (const plies of [1, 2]) for (const interrupted of [false, true]) {
    const disk = memoryStorage();
    const extra = format === 'current' ? { gameAt: stamp } : format === 'recovering' ? { recovery: 1 } : {};
    const raw = format === 'empty' ? null : JSON.stringify({ ...game, ...extra });
    if (raw) disk.setItem('kingdown.save', raw);
    const json = JSON.stringify({ ...game, moves: game.moves.slice(0, plies) });
    disk.setItem('kingdown.sync', JSON.stringify({ saved_game: { at: 900, json }, ...(interrupted && { recovery: 1 }) }));
    const match = format === 'legacy' && plies === game.moves.length && !interrupted;
    const expected = match ? JSON.stringify({ ...game, gameAt: 900 }) : raw;
    for (let visit = 0; visit < 2; visit++) {
      const page = { ...disk, getItem: vi.fn(disk.getItem) };
      expect(localAccess(page).blocked).toBe(false);
      if (format !== 'legacy' || match && visit) expect(page.getItem).not.toHaveBeenCalledWith('kingdown.sync');
      expect(disk.getItem('kingdown.save')).toBe(expected);
    }
  }
});
