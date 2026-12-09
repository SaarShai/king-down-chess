import { afterEach, expect, it, vi } from 'vitest';
import { buildResultShareText, type ResultShareSummary } from './result-share';
import { resultShareControl } from './result-share-control';

afterEach(() => vi.unstubAllGlobals());

it.each(['unavailable', 'rejected'])('selects the result text when sharing is %s and copies it on the next press', async failure => {
  const label = { textContent: '' };
  const field = { value: '', readOnly: false, select: vi.fn(), focus: vi.fn(), setAttribute() {}, remove: vi.fn() };
  const body = { append: vi.fn() };
  const attrs = new Map<string, string>();
  const control = Object.assign(new EventTarget(), {
    dataset: {}, classList: { add() {} }, isConnected: true, append() {},
    setAttribute: (k: string, v: string) => attrs.set(k, v), getAttribute: (k: string) => attrs.get(k),
    removeAttribute: (k: string) => attrs.delete(k), toggleAttribute() {},
    querySelector: (s: string) => s === '[data-button-label]' ? label : null,
    closest: () => ({ querySelector: () => body }),
  });
  vi.stubGlobal('document', { createElement: (tag: string) => tag === 'button' ? control : tag === 'textarea' ? field : { dataset: {} } });
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const summary: ResultShareSummary = { turns: 3, outcome: 'loss', ending: 'resign', army: 'RNBQKBNR', opponent: 'computer', king: null, signature: null };
  const announce = vi.fn(), share = vi.fn(async () => {
    if (failure === 'rejected') throw new Error('System share failed');
    return 'failed' as const;
  });
  const btn = resultShareControl(summary, announce, async () => null, share);
  btn.dispatchEvent(new Event('click'));
  await vi.waitFor(() => expect(field.select).toHaveBeenCalledOnce());
  expect([label.textContent, attrs.get('aria-label')]).toEqual(['Copy result text', 'Copy result text']);
  expect(body.append).toHaveBeenCalledWith(field);
  expect([field.readOnly, field.value]).toEqual([true, buildResultShareText(summary)]);
  btn.dispatchEvent(new Event('click'));
  await vi.waitFor(() => expect(label.textContent).toBe('Copied'));
  expect(writeText).toHaveBeenCalledWith(field.value);
  expect(attrs.get('aria-label')).toBe(label.textContent);
  expect(share).toHaveBeenCalledOnce();
  expect(field.remove).toHaveBeenCalledOnce();
});
