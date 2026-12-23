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

it('takes no second press on Send while the share sheet is open', async () => {
  const node = (): any => { const at = new Map<string, unknown>(), own: any = { style: { setProperty() {} }, at, append() {}, prepend() {}, focus() {}, addEventListener: (_: string, press: () => void) => { own.press = press; },
    setAttribute: (key: string, value: string) => at.set(key, value), hasAttribute: (key: string) => at.has(key), removeAttribute: (key: string) => at.delete(key), remove() {} }; return own; };
  const made: any[] = [], make = () => { const own = node(); made.push(own); return own; };
  let close!: () => void;
  const share = vi.fn(() => new Promise<void>(done => { close = done; }));
  vi.stubGlobal('document', { createElement: make, createElementNS: make });
  vi.stubGlobal('navigator', { share });
  const { finishScreen } = await import('./end');
  finishScreen(node(), 'archer', new Set(), () => {}, () => {});
  const send = made.find(each => each.textContent === 'Send');
  send.press(); send.press();
  expect(share).toHaveBeenCalledOnce();
  close(); await vi.waitFor(() => expect(send.hasAttribute('aria-busy')).toBe(false));
  send.press();
  expect(share).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});
