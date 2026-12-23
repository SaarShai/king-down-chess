import { expect, it, vi } from 'vitest';
import { sendScene } from './send';

it('shares the current scene and its own clean address', async () => {
  const share = vi.fn(), copy = vi.fn();
  expect(await sendScene('beast', share, copy)).toBe('shared');
  expect(share).toHaveBeenCalledExactlyOnceWith({
    text: 'Three captures. One turn. King down. Your turn.', url: 'https://kingdown.dev/beast.html',
  });
  expect(copy).not.toHaveBeenCalled();
});

it('does not copy on cancel and offers the link when copy fails', async () => {
  const share = vi.fn().mockRejectedValueOnce({ name: 'AbortError' }).mockRejectedValue(new Error());
  const copy = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
  expect(await sendScene('ogre', share, copy)).toBe('cancelled');
  expect(copy).not.toHaveBeenCalled();
  expect(await sendScene('ogre', share, copy)).toBe('copied');
  expect(copy.mock.calls[0][0]).toMatch(/https:\/\/kingdown.dev\/ogre.html$/);
  expect(await sendScene('ogre', share, copy)).toBe('manual');
});
