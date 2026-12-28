import { expect, it, vi } from 'vitest';
import { firstState, setPuzzles } from '../../puzzles/daily';
import * as cuts from '../play/page/dots';
import { open } from '../play/page/letters';
import type { Page } from '../play/page/frame';
import { solvedBox, startBox } from './hall-box';
import { SHARE_FAILED, sealName, sealNodes } from './screens';

vi.mock('../play/page/letters', async original => ({ ...await original<object>(), write: vi.fn() }));
vi.mock('../play/hall/asked', async original => ({ ...await original<object>(), phoneHall: () => true }));

it('keeps the original Share button when a clip opens, even after a picture result', async () => {
  open(cuts);
  const status = { textContent: '', setAttribute() {} }, source = { focus: vi.fn() }, swap = vi.fn();
  vi.stubGlobal('document', { createElement: () => status });
  try {
    const openClip = vi.fn(() => true);
    const onShare = vi.fn().mockResolvedValueOnce({ done: 'shared', copied: false, saved: false })
      .mockRejectedValueOnce(new Error('unavailable'));
    const box = solvedBox(firstState(1), { earlier: true, openClip, onShare });
    box.open!({ element: { querySelector: () => source }, swap } as unknown as Page);
    const share = box.first().keys.find(key => key.id === 'share')!;
    for (const [count, text] of [undefined, 'Shared.', SHARE_FAILED, ''].entries()) {
      if (count) {
        openClip.mockReturnValueOnce(false);
        await new Promise<void>(done => { source.focus.mockImplementationOnce(() => done()); share.press(); });
        expect(status.textContent).toBe(text);
      }
      share.press();
      await Promise.resolve();
      expect(openClip).toHaveBeenLastCalledWith(source);
      expect(onShare).toHaveBeenCalledTimes(count);
      expect(swap).toHaveBeenCalledTimes(count);
      expect(source.focus).toHaveBeenCalledTimes(count);
    }
  } finally { vi.unstubAllGlobals(); }
});

it('keeps the full explanation above the medals on the phone chest', () => {
  open(cuts);
  vi.stubGlobal('document', { createElement: () => ({ setAttribute() {} }) });
  try {
    for (let n = 1; n <= 28; n++) {
      const cheer = `${sealName(2)}: solved. ${setPuzzles(n)[2].explanation}`;
      const view = solvedBox(firstState(n), { earlier: true, async onShare() {} }, cheer).first();
      const prize = view.words!.find(line => line.word.tone === 'sun')!;
      expect(prize.text.split('\n').join(' ')).toContain(setPuzzles(n)[2].explanation);
      expect(prize.word.y! + (prize.text.split('\n').length - 1) * prize.word.step!, `Daily #${n}`).toBeLessThanOrEqual(616);
    }
  } finally { vi.unstubAllGlobals(); }
});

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
