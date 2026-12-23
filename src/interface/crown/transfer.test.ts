import { expect, it, vi } from 'vitest';
import { phonePicture, readyPicture } from './transfer';
import { SHARE_URL } from '../play/result-share';

const picture = new Blob(['sealed picture'], { type: 'image/png' });

it.each(['win', 'loss'] as const)('opens the sheet for %s on the press with one file and the public address', async outcome => {
  const share = vi.fn(async (_: ShareData) => {});
  const transfer = readyPicture(outcome, picture, undefined, { share, canShare: data => data.files?.length === 1 });
  expect(transfer.native).toBe(true);
  expect(share).not.toHaveBeenCalled();
  const pressed = transfer.send();
  expect(share).toHaveBeenCalledOnce();
  const payload = share.mock.calls[0][0];
  expect(Object.keys(payload).sort()).toEqual(['files', 'title', 'url']);
  expect(payload.url).toBe('https://kingdown.dev/');
  expect(payload.files?.[0].name).toBe('king-down-' + outcome + '.png');
  expect(await payload.files?.[0].text()).toBe('sealed picture');
  expect(await pressed).toBe('shared');
});

it('uses plain text for the link if the sheet rejects a URL beside the picture', async () => {
  const share = vi.fn(async (_: ShareData) => {});
  await readyPicture('win', picture, undefined, { share, canShare: ({ url }) => !url }).send();
  expect(share).toHaveBeenCalledWith({ title: 'King Down', files: [expect.any(File)], text: SHARE_URL });
});

it('cancellation has no side effect and no share target gets a second request', async () => {
  const share = vi.fn(async () => { throw new DOMException('Dismissed', 'AbortError'); });
  const download = vi.fn(() => true), copy = vi.fn(async () => true);
  const transfer = readyPicture('loss', picture, undefined, { share, download, copy, canShare: () => true });
  expect(await transfer.send()).toBe('cancelled');
  expect(share).toHaveBeenCalledTimes(1);
  expect(download).not.toHaveBeenCalled();
  expect(copy).not.toHaveBeenCalled();
});

it.each([undefined, () => false, () => { throw new Error('Unsupported'); }])('saves either way if file sharing is unavailable (%#)', async canShare => {
  const download = vi.fn(() => true), share = vi.fn(async () => {});
  const transfer = readyPicture('win', picture, undefined, { share, canShare, download });
  expect(transfer.native).toBe(false);
  expect(download).not.toHaveBeenCalled();
  expect(await transfer.send()).toBe('downloaded');
  expect(download).toHaveBeenCalledExactlyOnceWith(picture, 'king-down-win.png');
  expect(share).not.toHaveBeenCalled();
});

it('offers a tall composition in both phone orientations and the wide painting on tablet and desktop', () => {
  expect(phonePicture(390, 844, true)).toBe(true);
  expect(phonePicture(844, 390, true)).toBe(true);
  expect(phonePicture(768, 1024, true)).toBe(false);
  expect(phonePicture(1024, 480, false)).toBe(false);
});
