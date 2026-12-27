import { readFileSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';
import { mulberry32 } from '../../../lib/math';
import { HOMES } from './asked';
import { phoneHome, PHONE_LINEUP, PHONE_TALL, PHONE_WIDE } from './homes';
import { at, F, plan, type Kind } from '../lineup-way';

const root = new URL('../../../../', import.meta.url), read = (path: string) => readFileSync(new URL(path, root), 'utf8');

it('the first paint shows the floor of the lineup only before the castle, without a waiting match, after the first full match', () => {
  const page = read('next.html'), asks = /if \((home === 'e'[^\n]+?)\) document\.documentElement\.setAttribute\('data-lineup-first'/.exec(page)![1];
  const shows = ({ home = 'e', waits = false, games = 1, search = '?bar=sword' }: { home?: string; waits?: boolean; games?: number; search?: string }) => !!new Function('home', 'waits', 'query', 'read', 'website', `return ${asks}`)(home, waits, new URLSearchParams(search), () => ({ games }), true);
  expect(shows({ search: '?home=hall' })).toBe(true); expect(shows({})).toBe(true); expect(shows({ games: 0, search: '?bar=sword&games=6' })).toBe(true);
  for (const other of [{ home: 'a' }, { waits: true }, { games: 0 }, { search: '?home=hall&look=before' }, { search: '?bar=sword&games=0' }])expect(shows(other), JSON.stringify(other)).toBe(false);
  // The same files as Home itself, or the floor would jump.
  const file = '/ui/lands/home/e/lineup.webp'; expect(read('src/interface/pixel/opening.css')).toContain(`[data-home-place=e][data-lineup-first] { --place: url('${file}'); }`);
  expect(read('src/interface/play/hall/lineup.ts')).toContain('`url(\'${FOLDER}e/lineup.webp\')`');
  expect(read('src/interface/pixel/opening.css')).toContain(`[data-hall-phone][data-home-place=e][data-lineup-first] { --place: url('${PHONE_LINEUP.folder}hall.webp'); }`);
  for (const name of ['lineup', 'lineup-gold']) expect(statSync(new URL(`public/ui/lands/home/e/${name}.webp`, root)).size).toBeLessThan(150_000);
});

it('every piece leaves its old place and comes to rest on its new one, never outside the floor', () => {
  for (const [kind, from, to] of [['shuffle', 'QRNAKBBS', 'BQRGKRNL'], ['step', 'QRNAKBBS', 'BQRGKRNL'], ['swap', 'QRNAKBBS', 'QBNAKRBS']] as [Kind, string, string][]) {
    const ways = plan(from, to, kind, mulberry32(8)), end = Math.max(...ways.flatMap(({ legs }) => legs.map(leg => leg.end)));
    const line = (ms: number) => ways.map(way => at(way, ms)), order = (ms: number) => line(ms).sort((a, b) => a.file - b.file).map(({ piece }) => piece).join('');
    expect(order(0), kind).toBe(from); expect(order(end + 20 * F), kind).toBe(to); expect(end, kind).toBeLessThan(2000);
    for (const spot of line(end + 20 * F)) { expect(spot.file % 1).toBe(0); expect(spot.lift).toBeCloseTo(0); expect(spot.near).toBeCloseTo(0); }
    for (let ms = 0; ms < end; ms += F) for (const { file, lift } of line(ms)) { expect(file).toBeGreaterThan(-.001); expect(file).toBeLessThan(7.001); expect(lift).toBeLessThan(60); }
  }
});

it('on a phone every stone takes a finger, 66 dots for 44 pixels, and none lies on the row or on another', () => {
  const row = [22, 772, 540, 155] as const, boxes = [row, ...Object.values(PHONE_LINEUP.stones).map(({ at }) => at)];
  for (const [i, [x, y, w, h]] of boxes.entries()) {
    expect(Math.min(w, h)).toBeGreaterThanOrEqual(i === 6 ? 63 : 66); expect(x >= 0 && y >= 0 && x + w <= PHONE_WIDE && y + h <= PHONE_TALL).toBe(true);
    for (const [a, b, c, d] of boxes.slice(i + 1)) expect(x < a + c && a < x + w && y < b + d && b < y + h).toBe(false);
  }
});

it('on a phone every box lies on whole pixels, or a stone that is drawn alone would have rows of two heights', () => {
  for (const home of [PHONE_LINEUP, ...HOMES.map(phoneHome)]) for (const [name, { at }] of Object.entries(home.stones)) expect(at.map(n => n % 3), `${home.folder} ${name}`).toEqual([0, 0, 0, 0]);
});
