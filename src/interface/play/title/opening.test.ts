import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { handOffPlay } from './opening';

// Execute the same script a browser runs before any modules arrive.
const script = readFileSync('next.html', 'utf8').split('<script id="first-play">')[1].split('</script>')[0];
function boot(url = '/', saved = false) {
  const status = { textContent: '', cloneNode: () => ({ textContent: status.textContent }) };
  const first = {
    disabled: false, onclick: vi.fn(), setAttribute: vi.fn(), lastElementChild: status,
    querySelector: () => status, addEventListener: vi.fn(), matches: () => false,
  };
  let mounted = true;
  const opening = { hidden: true, firstElementChild: first, querySelector: () => first, remove: () => { mounted = false; } };
  const quick = { isConnected: true, click: vi.fn(), append: vi.fn() };
  const document = {
    getElementById: () => mounted ? opening : null, documentElement: { hasAttribute: () => false },
    querySelector: (selector: string) => selector.includes('.home-quick') ? quick : null,
  };
  vi.stubGlobal('document', document);
  runInNewContext(script, {
    window: { kingdownSupported: true }, document, URLSearchParams, location: new URL(url, 'https://example.test'),
    localStorage: { getItem: (key: string) => saved && key === 'kingdown.save' ? 'game' : null },
    sessionStorage: { getItem: () => null },
  });
  return { first, status, opening, quick };
}
afterEach(() => vi.unstubAllGlobals());

it('acknowledges a press before loading and hands exactly one start to Home', () => {
  const { first, status, opening, quick } = boot('/next.html?board=painted');
  expect(opening.hidden).toBe(false);
  first.onclick(); first.onclick();
  expect(first.disabled).toBe(true);
  expect(first.setAttribute).toHaveBeenCalledWith('aria-busy', 'true');
  expect(status.textContent).toBe('Starting…');
  expect(quick.click).not.toHaveBeenCalled();
  handOffPlay(); handOffPlay();
  expect(quick.append).toHaveBeenCalledWith({ textContent: 'Starting…' });
  expect(quick.click).toHaveBeenCalledOnce();
});

it('does not start without a press or offer to replace a save or a linked activity', () => {
  const { quick } = boot();
  handOffPlay();
  expect(quick.click).not.toHaveBeenCalled();
  expect(boot('/', true).opening.hidden).toBe(true);
  for (const url of ['/#learn', '/#join=link', '/?try=archer', '/?daily=1', '/missing']) {
    expect(boot(url).opening.hidden).toBe(true);
  }
});
