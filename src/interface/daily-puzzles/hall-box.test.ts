import { expect, it, vi } from 'vitest';
import { firstState, setPuzzles } from '../../puzzles/daily';
import * as cuts from '../play/page/dots';
import { open } from '../play/page/letters';
import { startBox } from './hall-box';
import { sealNodes } from './screens';

vi.mock('../play/page/letters', async original => ({ ...await original<object>(), write: vi.fn() }));
vi.mock('../play/hall/asked', async original => ({ ...await original<object>(), phoneHall: () => true }));

it('covers both unavailable phone tiles with dark coins while preserving their state', () => {
  open(cuts);
  const state = firstState(), box = startBox({ state, puzzles: setPuzzles(1) }, { onBegin() {} }).first();
  const drawImage = vi.fn();
  box.paint!({ drawImage, fillRect() {} } as unknown as CanvasRenderingContext2D, '', file => file as unknown as HTMLImageElement);
  for (const i of [1, 2]) {
    expect(sealNodes(state)[i].status).toBe('locked');
    expect(drawImage).toHaveBeenCalledWith('/ui/lands/daily/signs.webp', i * 120, 192, 120, 96, i === 1 ? 233 : 356, 644, 120, 96);
  }
});
