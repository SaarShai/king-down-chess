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

/** Run the script that asks for the first picture, and finish its files by hand. */
function firstPicture(url: string, style: string | null = null) {
  const script = readFileSync('next.html', 'utf8').split('<script id="art-first">')[1].split('</script>')[0];
  const files: { src: string; onload(event: object): void; onerror(event: object): void }[] = [], root = new Set<string>();
  const window: { kdArt?: Promise<void> } = {}, gone = vi.fn();
  runInNewContext(script, {
    window, URLSearchParams, location: new URL(url, 'https://example.test'), localStorage: { getItem: () => style }, matchMedia: () => ({ matches: true }),
    Image: class { src = ''; constructor() { files.push(this as never); } }, setTimeout: vi.fn(), addEventListener: vi.fn(),
    document: { documentElement: { setAttribute: (name: string) => root.add(name) } },
  });
  void window.kdArt!.then(gone);
  return { files, root, gone };
}

it('shows the sharp painting only when its file is complete', async () => {
  const { files, root, gone } = firstPicture('/', 'paper');
  expect(files.map(file => file.src)).toEqual(['/interface/dusk-phone.webp']); expect(root.size).toBe(0);
  files[0].onload({ type: 'load' }); await Promise.resolve();
  expect(root).toEqual(new Set(['data-dusk'])); expect(gone).toHaveBeenCalledOnce();
  // A failed file starts the page all the same, on the blurred copy.
  const lost = firstPicture('/', 'paper');
  lost.files[0].onerror({ type: 'error' }); await Promise.resolve();
  expect(lost.root.size).toBe(0); expect(lost.gone).toHaveBeenCalledOnce();
  // A piece link shows its piece first: the painting follows and says itself when it is there.
  const link = firstPicture('/?try=archer', 'paper');
  link.files[0].onload({ type: 'load' });
  expect(link.root.size).toBe(0); expect(link.files[1].src).toBe('/interface/dusk-phone.webp');
  link.files[1].onload({ type: 'load' }); expect(link.root.has('data-dusk')).toBe(true);
});

it('asks for the drawn picture of the Pixel look, and never for the painting', () => {
  for (const [url, style] of [['/', 'pixel'], ['/', null], ['/?board=pixel', null]] as const) {
    const { files, root } = firstPicture(url, style);
    expect(files.map(file => file.src)).toEqual(['/ui/pixel-art/home-tall.webp']); expect(root).toEqual(new Set(['data-look']));
  }
  expect(firstPicture('/', 'paper').root.size).toBe(0);
  const css = readFileSync('src/interface/pixel/opening.css', 'utf8').replace(/\/\*[\s\S]*?\*\/|@font-face \{[^}]*\}/g, '');
  expect(css.match(/^\S.*(?=\{)/gm)!.map(line => line.trim())).toEqual([':root[data-look=pixel]', '@media (min-width: 465px)']);
});

it('keeps the painting out of the picture below, and fades it only for a player who wants motion', () => {
  const css = readFileSync(new URL('./opening.css', import.meta.url), 'utf8');
  expect(css.match(/--far:[^;]*;/)![0]).not.toContain('var(--vista)');
  expect(css).toContain(':root[data-dusk] { --dusk-seen: 1; }');
  expect(css.match(/transition: opacity/g)).toHaveLength(1);
  expect(css).toMatch(/no-preference\) \{\s*:root:not\(\[data-motion=reduce\]\) body::after \{ transition: opacity \.25s; \}/);
});

/** The page script's mark for the Daily line, for what the browser has stored. */
function keepsLine(stored: Record<string, string>) {
  const root = new Set<string>(), opening = { hidden: true, firstElementChild: {} };
  const localStorage = Object.assign(Object.create({ getItem: (key: string) => stored[key] ?? null }), stored);
  runInNewContext(script, {
    window: { kingdownSupported: true }, URLSearchParams, location: new URL('/', 'https://example.test'), localStorage,
    document: { getElementById: () => opening, documentElement: { setAttribute: (name: string) => root.add(name) } },
    sessionStorage: { getItem: () => null },
  });
  expect(opening.hidden).toBe(false);
  return root.has('data-daily-line');
}

it('keeps the place of the Daily line for a player who comes back, and only then', () => {
  const seen = { 'kingdown.solo-launch-seen': '1' };
  expect(keepsLine({})).toBe(false);
  expect(keepsLine(seen)).toBe(false);
  expect(keepsLine({ ...seen, 'kingdown.three-seals.v1': '0', 'kingdown.progress': '{"games":0}' })).toBe(false);
  expect(keepsLine({ ...seen, 'kingdown.three-seals.v1': '1' })).toBe(true);
  expect(keepsLine({ ...seen, 'kingdown.progress': '{"games":2}' })).toBe(true);
  expect(keepsLine({ ...seen, 'kingdown.dailyPuzzles.v2.3': '{}' })).toBe(true);
  // A damaged record must not keep Play away.
  expect(keepsLine({ ...seen, 'kingdown.progress': 'x' })).toBe(false);
  // Home and the first picture add the same height.
  const css = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
  expect(css('./opening.css')).toMatch(/\[data-daily-line\] #opening \{ padding-bottom: calc\(var\(--cover-base\) \+ var\(--daily-line\)\)/);
  expect(css('./progress.css')).toMatch(/data-daily-line\] \*\)\) \{ padding-bottom: var\(--daily-line\)/);
});
