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
function firstPicture(url: string, style: string | null = null, stored: Record<string, string> = {}) {
  const script = readFileSync('next.html', 'utf8').split('<script id="art-first">')[1].split('</script>')[0];
  const files: { src: string; onload(event: object): void; onerror(event: object): void }[] = [], root = new Set<string>();
  const window: { kdArt?: Promise<void> } = {}, gone = vi.fn();
  let sky = (_name: string) => {}, first = '';
  runInNewContext(script, {
    window, innerWidth: 390, innerHeight: 844, devicePixelRatio: 3, navigator: { onLine: true }, URLSearchParams, location: new URL(url, 'https://example.test'), localStorage: { getItem: (key: string) => key === 'kingdown.board-style' ? style : stored[key] ?? null }, matchMedia: () => ({ matches: true }),
    Image: class { src = ''; constructor() { files.push(this as never); } }, setTimeout: vi.fn(), addEventListener: vi.fn(),
    PerformanceObserver: class { constructor(private seen: (list: object) => void) {} observe() { sky = name => this.seen({ getEntries: () => [{ name }] }); } },
    document: { documentElement: { setAttribute: (name: string, value: string) => { if (name === 'data-first') first = value; else root.add(name); } } },
  });
  void window.kdArt!.then(gone);
  return { files, root, gone, first, sky };
}

it('shows the sharp painting only when its file is complete', async () => {
  const { files, root, gone } = firstPicture('/?board=paper');
  expect(files.map(file => file.src)).toEqual(['/interface/dusk-phone.webp']); expect(root.has('data-dusk')).toBe(false);
  files[0].onload({ type: 'load' }); await Promise.resolve();
  expect(root).toEqual(new Set(['data-kingdown-site', 'data-kings', 'data-dusk'])); expect(gone).toHaveBeenCalledOnce();
  // A failed file starts the page all the same, on the blurred copy.
  const lost = firstPicture('/?board=paper');
  lost.files[0].onerror({ type: 'error' }); await Promise.resolve();
  expect(lost.root.has('data-dusk')).toBe(false); expect(lost.gone).toHaveBeenCalledOnce();
  // A piece link shows its piece first: the painting follows and says itself when it is there.
  const link = firstPicture('/?try=archer&board=paper');
  link.files[0].onload({ type: 'load' });
  expect(link.root.has('data-dusk')).toBe(false); expect(link.files[1].src).toBe('/interface/dusk-phone.webp');
  link.files[1].onload({ type: 'load' }); expect(link.root.has('data-dusk')).toBe(true);
});

it('waits for the drawn sky of the Pixel look, and never asks for the painting', async () => {
  for (const [url, style] of [['/', null], ['/', 'pixel'], ['/', 'paper'], ['/', 'classic'], ['/?board=pixel', 'paper']] as const) {
    const { files, root, gone, sky } = firstPicture(url, style);
    expect(files.map(file => file.src)).toEqual(['']); expect(root).toEqual(new Set(['data-kingdown-site', 'data-hall-phone', 'data-hall-first', 'data-home-place', 'data-look', 'data-kings', 'data-dusk']));
    sky('https://example.test/assets/title-abc.webp'); await Promise.resolve(); expect(gone).not.toHaveBeenCalled();
    sky('https://example.test/assets/versus-tall-abc.webp'); await Promise.resolve(); expect(gone).toHaveBeenCalledOnce();
  }
  expect(firstPicture('/?board=paper').root.has('data-look')).toBe(false);
  for (const url of ['/?look=before', 'capacitor://localhost/']) {
    const { root } = firstPicture(url);
    expect(root.has('data-hall-first')).toBe(false);
    expect(root.has('data-kingdown-site')).toBe(url.startsWith('/'));
  }
  const css = readFileSync('src/interface/pixel/opening.css', 'utf8').replace(/\/\*[\s\S]*?\*\/|@font-face \{[^}]*\}/g, '');
  // The rule for the size of the kings also asks for data-kings; no rule reaches another look.
  expect([...new Set(css.match(/:root[^\s{]*/g))].filter(root => !/^:root\[data-look=pixel\](\[data-(?:kings|hall-first)\])?$/.test(root))).toEqual([]);
});

it('knows which Home comes, so that Play, the wood and the kings stand at their places from the first picture', () => {
  const look = (stored: Record<string, string>) => { const { first, root } = firstPicture('/', null, stored); return [first, root.has('data-kings')]; };
  expect(look({})).toEqual(['visit', true]);
  expect(look({ 'kingdown.progress': '{"games":2}' })).toEqual(['match', true]);
  expect(look({ 'kingdown.game-type': 'cards' })).toEqual(['match', true]);
  // With Powers on the player has chosen the kings: Home shows them.
  expect(look({ 'kingdown.game-type': 'both' })).toEqual(['match', false]);
  expect(look({ 'kingdown.save': '{"moves":["e2e4"]}' })).toEqual(['saved', false]);
  expect(look({ 'kingdown.save': '{"moves":[],"gameAt":0}' })).toEqual(['visit', true]);
  // Home has no measures of its own: both read the lines of title/opening.css.
  const css = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
  expect(css('../oak/home.css')).not.toMatch(/--(?:edge|doors|play|tile|plate|deal|inner|lift|head|board|apart): /);
  expect(css('./opening.css')).toMatch(/body::before, body::after, #opening, \.play-home \{\s*--edge:/);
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

it('keeps the place of the Daily line for a player who opened them, and only then', () => {
  const seen = { 'kingdown.solo-launch-seen': '1' };
  expect(keepsLine({})).toBe(false);
  expect(keepsLine(seen)).toBe(false);
  expect(keepsLine({ ...seen, 'kingdown.three-seals.v1': '0', 'kingdown.progress': '{"games":0}' })).toBe(false);
  expect(keepsLine({ ...seen, 'kingdown.three-seals.v1': '1' }), 'only the dot on Daily').toBe(false);
  expect(keepsLine({ ...seen, 'kingdown.progress': '{"games":2}' })).toBe(false);
  expect(keepsLine({ ...seen, 'kingdown.dailyPuzzles.v2.3': '{}' })).toBe(true);
  // Home and the first picture add the same height.
  const css = readFileSync(new URL('./opening.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\[data-daily-line\] :is\(#opening, \.play-home\)[^{]*\{\s*--line: \.75rem;/);
  expect(css).toMatch(/#opening:not\(\[hidden\]\) \{[^}]*padding: [^;]*var\(--line\)/);
});
