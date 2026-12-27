import { readFileSync, statSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { drawHome, fitOf, HALL_WINDOW, hallAsked, HOME_KEY, HOMES, lineOf, PHONE_WINDOW } from './asked';
import { KINGS, type KingName } from '../../../rules/rules';
import { kingLabel, text } from '../texts';
import { fit, open, widthOf } from '../page/letters';
import * as cuts from '../page/dots';
import { grain, inRay, LINES, WORDS, wordsAt } from './hall';
import { HALL as STONES, PLACES, TALL, WIDE } from './homes';

const root = new URL('../../../../', import.meta.url), read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const SHEET = 1609, pictures = ['hall', 'down', 'bare', 'words'].map(name => new URL(`public/ui/lands/home/${name}.webp`, root));

it('stands only with its switch, comes with the sword, and can be left out', () => {
  expect(['', '?bar=c', '?home=plain&bar=sword', '?home=plain'].map(search => hallAsked(search))).toEqual([false, false, false, false]);
  expect(['?home=hall', '?bar=sword', '?land=on&bar=sword&games=6'].map(search => hallAsked(search))).toEqual([true, true, true]);
});

it('the first paint asks the same question for the same window', () => {
  const page = read('next.html');
  for (const window of [HALL_WINDOW, PHONE_WINDOW]) expect(page).toContain(`matchMedia('${window}')`);
  const asks = /query && \((query\.get\('home'\)[^;]+?)\) && \(matchMedia/.exec(page)![1];
  const initial = new Function('query', 'website', `return ${asks}`);
  try {
    for (const website of [true, false]) {
      vi.stubGlobal('document', { documentElement: { hasAttribute: (key: string) => key === 'data-kingdown-site' && website } });
      for (const search of ['', '?look=before', '?bar=c', '?bar=sword', '?home=hall', '?home=plain&bar=sword', '?home=hall&bar=c']) {
        expect(!!initial(new URLSearchParams(search), website), search).toBe(hallAsked(search));
      }
      expect(hallAsked('')).toBe(website);
    }
  } finally { vi.unstubAllGlobals(); }
  // The second stone stays in place for New match even before a first visit loads.
  const paint = read('src/interface/pixel/opening.css'); expect(paint).toContain("url('/ui/lands/home/bare.webp')"); expect(paint).not.toContain('[data-hall-first][data-first=visit]');
  // The first paint has its words: PLAY is a part of the hall, and CONTINUE stands on its place in the file of the words.
  expect(paint).toMatch(/data-first=saved\][^}]+words\.webp'\) 0 0 \/ 718px 1609px/); expect(WORDS.CONTINUE.at).toEqual(STONES.play.at.slice(0, 2));
  // It ends when the game stands: without this word it would lie over the match.
  expect(/data-hall-first\][^}]+\{[^}]+\}\s*&::after \{([^}]+)\}/.exec(paint)![1]).toContain('content: var(--show-opening, none)');
  // The page files wait for the first picture, so they must know the picture of each Home, in the window and on a phone, and not its words.
  const waits = new RegExp(/return \/(versus-.+?)\/\.test\(entry\.name\)/.exec(page)![1]), files = (name: string) => [...paint.matchAll(new RegExp(`--${name}: url\\('([^']+)'\\)`, 'g'))].map(found => found[1]);
  expect(files('place').length).toBeGreaterThan(13); expect(files('place').filter(file => !waits.test(file))).toEqual([]); expect(files('place-words').filter(file => waits.test(file))).toEqual([]);
});

it('stands in the middle of other windows, whole and with its words in sight, and the first paint does the same sum', () => {
  const text = /fitOf = (function \(wide[\s\S]+?\n {8}\});/.exec(read('next.html'))![1], first = new Function(`return ${text}`)() as typeof fitOf;
  for (const dpr of [1, 1.25, 2, 2.625, 3]) for (let wide = 320; wide < 2600; wide += 37) for (let high = 400; high < 1500; high += 41) {
    const fit = fitOf(wide, high, dpr); expect(first(wide, high, dpr)).toEqual(fit); if (!fit) continue;
    const { k, x, y, w, h, phone } = fit, [side, top, foot, full, tall] = phone ? [9, 56, 36, 585, 1266] : [0, 0, 0, 718, 937];
    expect(phone).toBe(wide < 600); expect(w * k).toBeCloseTo(wide); expect(h * k).toBeCloseTo(high);
    // What holds a word or a key is on the screen; a dot is rounded to a pixel.
    expect(x).toBeGreaterThan(-side - 1); expect(x + full).toBeLessThan(w + side + 1); expect(y).toBeGreaterThan(-top - 1); expect(y + tall).toBeLessThan(h + foot + 1);
  }
  // The two sizes of the pictures would stand as they are.
  expect(fitOf(718, 937, 2)).toMatchObject({ k: 1, x: 0, y: 0, soft: false }); expect(fitOf(390, 844, 3)).toMatchObject({ phone: true, x: 0, y: 0, soft: false }); expect(fitOf(390, 844, 3)!.k).toBeCloseTo(2 / 3);
  expect(fitOf(1440, 900, 2)).toMatchObject({ phone: false, soft: true }); expect(fitOf(1728, 1000, 2)).toMatchObject({ k: 1, soft: false });
  // A small window, and a phone on its side, keep the plain pages: these words would be too small.
  expect([fitOf(1280, 600, 1), fitOf(844, 390, 3), fitOf(320, 568, 2)]).toEqual([undefined, undefined, undefined]);
});

it('opens with one of the seven Homes by chance, never the same twice in a row, and the first paint draws it by the same rule', () => {
  expect(HOMES).toHaveLength(7);
  for (const last of [null, ...HOMES]) { const seen = new Set(Array.from({ length: 70 }, (_, n) => drawHome(last, null, n / 70))); expect(seen.size, String(last)).toBe(last ? 6 : 7); expect(seen.has(last as never)).toBe(false); }
  expect(drawHome('a', 'a')).toBe('a'); expect(drawHome(null, 'nowhere', .999)).toBe('f');
  // Without a line the last one stands again: only its pictures are on the device.
  expect(drawHome('c', null, .999, false)).toBe('c'); expect(drawHome('c', 'a', .999, false)).toBe('a'); expect(drawHome(null, null, 0, false)).toBe('hall');
  const script = /var homes = \[[\s\S]+?catch \(e\) \{\}\n(?= {8}\})/.exec(read('next.html'))![0], css = read('src/interface/pixel/opening.css'), log: string[] = [];
  for (const asked of ['', 'c', 'nowhere']) for (let n = 0; n < 40; n++) {
    const store = new Map([[HOME_KEY, log.at(-1) ?? 'hall']]); let home = '';
    new Function('query', 'localStorage', 'document', 'Math', script)(new URLSearchParams(asked && `place=${asked}`), { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) }, { documentElement: { setAttribute: (_: string, value: string) => { home = value; } } }, { floor: Math.floor, random: () => (n * .37) % 1 });
    expect(HOMES).toContain(home); expect(store.get(HOME_KEY)).toBe(home); if (asked === 'c') expect(home).toBe('c'); else expect(home).not.toBe(log.at(-1)); log.push(home);
  }
  for (const [name, { folder, sheet }] of Object.entries(PLACES)) { expect(css).toContain(`[data-home-place=${name}] { --place: url('${folder}hall.webp'); --place-words: url('${folder}words.webp'); }`); expect(css).toContain(`718px ${sheet}px`); }
});

it('names on the second stone what stands behind the hall', () => {
  const now = { invites: [], rows: 0, waits: false, first: false, rival: 'Shadow King' };
  expect(lineOf(now)).toBe('vs Shadow King');
  expect(lineOf({ ...now, first: true })).toBe('New match');
  expect(lineOf({ ...now, waits: true })).toBe('New match');
  expect(lineOf({ ...now, waits: true, rows: 2 })).toBe('Your games');
  expect(lineOf({ ...now, rows: 1, invites: ['Anna'] })).toBe('Anna invites you');
  expect(lineOf({ ...now, rows: 3, first: true, invites: ['Anna', 'Ben'] })).toBe('2 invites');
});

it('has a drawn word for every King, and for all that Home can say on a stone', () => {
  for (const king of Object.keys(KINGS) as KingName[]) expect(LINES, king).toContain(`vs ${kingLabel(king, 1)}`);
  for (const side of [0, 1] as const) expect(LINES).toContain(`vs ${kingLabel(undefined, side)}`);
  for (const word of [text.resume.toUpperCase(), 'Sign in', 'New match', 'Your games']) expect(WORDS, word).toHaveProperty([word]);
  // Each word lies in the file, on its own dots. CONTINUE lies in the window, and all others below it.
  const boxes = Object.entries(WORDS).flatMap(([name, { at, down }]) => { const [, , w, h] = STONES[name === 'CONTINUE' ? 'play' : name === 'Sign in' ? 'sign' : 'line'].at; return [at, ...down ? [down] : []].map(([x, y]) => [x, y, w, h]); });
  for (const [i, [x, y, w, h]] of boxes.entries()) {
    expect(x >= 0 && y >= 0 && x + w <= WIDE && y + h <= SHEET, String(i)).toBe(true);
    for (const [j, [a, b, c, d]] of boxes.entries()) if (i !== j) expect(x < a + c && a < x + w && y < b + d && b < y + h, `${i} and ${j}`).toBe(false);
  }
});

it('every stone lies in the picture, takes a finger, and shares no dot with another', () => {
  for (const all of [STONES, ...Object.values(PLACES).map(({ stones }) => stones)].map(stones => Object.entries(stones))) for (const [name, { at: [x, y, w, h], word }] of all) {
    expect(x >= 0 && y >= 0 && x + w <= WIDE && y + h <= TALL, name).toBe(true);
    expect(Math.min(w, h), name).toBeGreaterThanOrEqual(44);
    if (word) { expect(word.room, name).toBeLessThan(w); const capital = word.high * .36; expect(word.y - capital > y && word.y + capital < y + h, name).toBe(true); }
    for (const [other, { at: [a, b, c, d] }] of all) if (other !== name) expect(x < a + c && a < x + w && y < b + d && b < y + h, `${name} and ${other}`).toBe(false);
  }
});

it('the pictures are drawn for this window, one dot for one pixel, and stay below 500 KB together', () => {
  const size = (file: URL) => {
    const data = readFileSync(file); expect(data.toString('latin1', 0, 4) + data.toString('latin1', 8, 12)).toBe('RIFFWEBP');
    const extended = data.toString('latin1', 12, 16) === 'VP8X', bits = data.readUInt32LE(21);
    return extended ? [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1] : [(bits & 0x3fff) + 1, (bits >> 14 & 0x3fff) + 1];
  };
  const weight = (files: URL[]) => files.reduce((sum, file) => sum + statSync(file).size, 0);
  for (const file of pictures) expect(size(file), file.pathname).toEqual([WIDE, file.pathname.endsWith('words.webp') ? SHEET : TALL]);
  expect(weight(pictures)).toBeLessThan(500_000);
  for (const { folder, sheet } of Object.values(PLACES)) {
    const files = ['hall', 'words', 'down'].map(name => new URL(`public${folder}${name}.webp`, root));
    for (const file of files) expect(size(file), file.pathname).toEqual([WIDE, file.pathname.endsWith('words.webp') ? sheet : TALL]);
    expect(weight(files), folder).toBeLessThan(500_000);
  }
});

it('sets the second line of the six other places in the letters of the game, in one size for every King, and has the pressed Continue in the file', () => {
  open(cuts);
  for (const [name, home] of Object.entries(PLACES)) {
    const { word, at: [, y, , h] } = home.stones.line, line = (king: string) => `vs ${king}, `, levels = [text.casual, text.clever, text.club];
    for (const king of Object.keys(KINGS) as KingName[]) for (const level of levels) expect(fit(line(kingLabel(king, 1)) + level, word!.high, word!.room).size, `${name}: ${king} ${level}, ${widthOf(line(kingLabel(king, 1)) + level, word!.high)} dots`).toBe(word!.high);
    expect(widthOf('Your games', word!.high)).toBeLessThan(word!.room); expect(word!.y - word!.high * .36 > y && word!.y + word!.high * .36 < y + h, name).toBe(true);
    const { CONTINUE } = wordsAt(home), [, , , high] = home.stones.play.at; expect(CONTINUE.down![1] >= TALL && CONTINUE.down![1] + high <= TALL + 96, name).toBe(true);
  }
});

it('dust stays in the ray, off the King and the Pawn, and moves by one dot at a time', () => {
  for (const [x, y] of [[300, 440], [545, 360], [495, 430], [400, 200], [360, 620]]) expect(inRay(x, y), `${x}, ${y}`).toBe(false);
  let seen = 0;
  for (let i = 0; i < 13; i++) for (let beat = 0, last: readonly [number, number] | undefined; beat < 4000; beat++) {
    const now = grain(i, beat);
    if (now) { seen++; expect(inRay(...now)).toBe(true); if (last) expect(Math.abs(now[1] - last[1])).toBeLessThanOrEqual(1); }
    last = now;
  }
  expect(seen).toBeGreaterThan(5000);
});

it('no window opens in the hall: its light goes, and comes back on the way home', () => {
  const door = read('src/interface/motion/door.ts');
  expect(door).toContain('if (home.dataset.hall !== undefined) return dusk(home, open);');
  expect(door).toMatch(/function dusk\([^{]+\{\n\s+if \(!open\) for \(const flying of document\.querySelectorAll\('\.motion-plate, \.shell-dialog-ghost'\)\) \{ settle\(flying\); flying\.remove\(\); \}/); // neither the panel of a closed Menu nor its gold edge crosses it
  expect(door.indexOf('return dusk(')).toBeLessThan(door.indexOf("const box = button?.getBoundingClientRect(), view = { width: innerWidth, height: innerHeight };\n  if (still()"));
});

it('checks Reduce Motion after decoding and on each tick of the moving Home', () => {
  const breath = read('src/interface/play/hall/hall.ts').split('function breathe(')[1].split('const DUST')[0];
  expect(breath).toMatch(/map.decode\(\)\]\).then[^]+?reducedMotion\(\)\) \{ canvas.remove\(\); return; \}[^]+?dots\(picture\)/);
  expect(breath).toContain('if (!canvas.isConnected || reducedMotion()) { clearInterval(timer); canvas.remove(); }');
});
