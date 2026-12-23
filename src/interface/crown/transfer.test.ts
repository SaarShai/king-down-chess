import { expect, it, vi } from 'vitest';
import { phonePicture, readyPicture } from './transfer';

const picture = new Blob(['sealed picture'], { type: 'image/jpeg' });
const words = { text: 'I brought down the Shadow King in 14 turns. Can you end him in one?', url: 'https://kingdown.dev/beast.html' };

it.each(['win', 'loss'] as const)('opens the sheet for %s on the press with one file, the line and the link', async outcome => {
  const share = vi.fn(async (_: ShareData) => {});
  const transfer = readyPicture(outcome, picture, words, { share, canShare: data => data.files?.length === 1 });
  expect(transfer.native).toBe(true);
  expect(share).not.toHaveBeenCalled();
  const pressed = transfer.send();
  expect(share).toHaveBeenCalledOnce();
  const payload = share.mock.calls[0][0];
  expect(Object.keys(payload).sort()).toEqual(['files', 'text', 'title', 'url']);
  expect(payload).toMatchObject(words);
  expect(payload.files?.[0].name).toBe('king-down-' + outcome + '.jpg');
  expect(payload.files?.[0].type).toBe('image/jpeg');
  expect(await payload.files?.[0].text()).toBe('sealed picture');
  expect(await pressed).toBe('shared');
});

it('uses plain text for the link if the sheet rejects a URL beside the picture', async () => {
  const share = vi.fn(async (_: ShareData) => {});
  await readyPicture('win', picture, words, { share, canShare: ({ url }) => !url }).send();
  expect(share).toHaveBeenCalledWith({ title: 'King Down', files: [expect.any(File)], text: words.text + '\n' + words.url });
});

it('cancellation has no side effect and no share target gets a second request', async () => {
  const share = vi.fn(async () => { throw new DOMException('Dismissed', 'AbortError'); });
  const download = vi.fn(() => true), copy = vi.fn(async () => true);
  const transfer = readyPicture('loss', picture, words, { share, download, copy, canShare: () => true });
  expect(await transfer.send()).toBe('cancelled');
  expect(share).toHaveBeenCalledTimes(1);
  expect(download).not.toHaveBeenCalled();
  expect(copy).not.toHaveBeenCalled();
});

it.each([undefined, () => false, () => { throw new Error('Unsupported'); }])('shares the line and the link if file sharing is unavailable (%#)', async canShare => {
  const download = vi.fn(() => true), share = vi.fn(async () => {});
  const transfer = readyPicture('win', picture, words, { share, canShare, download });
  expect(transfer.native).toBe(false);
  expect(await transfer.send()).toBe('shared');
  expect(share).toHaveBeenCalledExactlyOnceWith({ title: 'King Down', ...words });
  expect(download).not.toHaveBeenCalled();
});

it.each(['no sheet', 'a sheet that fails'])('copies the line and the link and saves the picture beside them with %s', async kind => {
  const download = vi.fn(() => true), copy = vi.fn(async () => true);
  const share = kind === 'no sheet' ? undefined : async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  expect(await readyPicture('win', picture, words, { share, download, copy }).send()).toBe('copied');
  expect(copy).toHaveBeenCalledExactlyOnceWith(words.text + ' ' + words.url);
  expect(download).toHaveBeenCalledExactlyOnceWith(picture, 'king-down-win.jpg');
});

it('never only saves: a refused copy is a failure, and the sheet then offers the words to select', async () => {
  const download = vi.fn(() => true);
  expect(await readyPicture('draw', picture, words, { download, copy: async () => false }).send()).toBe('failed');
  expect(await readyPicture('draw', picture, words, { download }).send()).toBe('failed');
  expect(download).not.toHaveBeenCalled();
});

it('offers a tall composition in both phone orientations and the wide painting on tablet and desktop', () => {
  expect(phonePicture(390, 844, true)).toBe(true);
  expect(phonePicture(844, 390, true)).toBe(true);
  expect(phonePicture(768, 1024, true)).toBe(false);
  expect(phonePicture(1024, 480, false)).toBe(false);
});
