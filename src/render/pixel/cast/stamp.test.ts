import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { CastPlayer } from './clips';
import { blocksOf, castArt, castWhole } from './load';

const file = (name: string) => readFileSync(new URL(`./sheets/painted/${name}.png`, import.meta.url)), art = async (name: string) => castArt(new Uint8Array(file(name)));
it.each(['king-spirit', 'king-shadow'])('%s stamps for Firewall: from his standing drawing back to it, contact with the stone when the fire starts', async name => {
  const { sheet, ...rest } = await art(name); expect(castWhole({ sheet, ...rest })).toBe(true); expect(file(name).length).toBeLessThanOrEqual(75 * 1024);
  const { frames } = sheet.clips.stamp, [plant] = sheet.marks.stamp!.plant!, player = new CastPlayer(sheet);
  expect(frames[0][0]).toBe(sheet.rest); expect(frames.at(-1)![0]).toBe(sheet.rest); expect(plant).toBe(510);
  expect(frames.every(([cell, x, y]) => x === 0 && y === 0 && (sheet.cells[cell][5] ?? 0) === 0)).toBe(true); // he never leaves his square
  // The head drops after contact.
  let t = 0; const tall = (ms: number) => { t = 0; for (const [cell, , , long] of frames) { if (t + long > ms) return sheet.cells[cell][3]; t += long; } return 0; };
  expect(tall(plant + 220)).toBeLessThan(tall(plant - 60) - 4); expect(player.firewall).toEqual({ clip: 'stamp', contact: plant });
  expect(player.act(player.firewall.clip)).toBe(true);
});

it.each(['king-flame', 'king-mud', 'king-stratus', 'king-frost'])('%s lights Firewall at the contact of his own power', async name => {
  const bytes = readFileSync(new URL(`./sheets/${name}.png`, import.meta.url));
  const { sheet } = await castArt(new Uint8Array(bytes));
  const player = new CastPlayer(sheet);
  expect(player.firewall).toEqual({ clip: 'power', contact: sheet.marks.power!.sign });
  expect(player.firewall.contact).toBeGreaterThan(0);
  expect(player.act(player.firewall.clip)).toBe(true);
});

it('Spirit keeps the open robe and strikes with a separate glove on the first spark', async () => {
  const { sheet, width, numbers } = await art('king-spirit');
  const { frames } = sheet.clips.stamp;
  const { footX, plant } = sheet.marks.stamp!;
  expect(frames).toHaveLength(36);
  expect(new Set(frames.map(f => f[0])).size).toBe(35);
  expect(frames.slice(0, -1).every(f => f[3] <= 45)).toBe(true);
  for (const [i] of [...sheet.clips.stand.frames, ...frames]) {
    const [x, y, , h, pivot] = sheet.cells[i];
    const start = (y + h - 7) * width + x + pivot - 9;
    expect(Array.from(numbers.subarray(start, start + 19), n => n ? '#' : '.').join('')).toContain('......');
  }
  const line = (ms: number) => {
    const [x, y, w, h, pivot] = sheet.cells[new CastPlayer(sheet).at('stamp', ms)!.cell];
    const floor = (y + h - 1) * width + x;
    return numbers.subarray(floor + pivot, floor + w);
  };
  expect(line(plant![0] - 1).some(Boolean)).toBe(false);
  const contact = line(plant![0]);
  expect(contact[footX!]).toBeGreaterThan(0);
  expect(Array.from(contact, n => n ? '#' : '.').join('')).toMatch(/^\.+#+\.{2,}#+\.*$/);
});

const kings = ['king-frost', 'king-flame', 'king-stratus', 'king-mud'];
const picture = (path: string) => new Uint8Array(readFileSync(new URL(`./sheets/${path}.png`, import.meta.url)));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });
async function open(name: string, search = '?bar=sword', loss?: 'missing' | 'late') {
  vi.stubGlobal('location', { search });
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const path = /sheets\/(.+)\.png/.exec(url)![1]; requests.push(path);
    if (path.startsWith('stamp/')) {
      if (loss === 'late') return new Promise<Response>(() => {});
      if (loss === 'missing') return new Response('', { status: 404 });
    }
    return new Response(picture(path));
  });
  const { loadCast } = await import('./load');
  return { requests, king: (await loadCast(name))! };
}

// Keep the exact four selected sheets. In this cut Earth has ivory plates during the stamp in Black.
it('matches the four selected Firewall films', () => {
  expect(kings.map(k => createHash('sha256').update(picture('stamp/' + k)).digest('hex'))).toEqual([
    '1cfca49c92c1cb3cec62e89a5c4f50050712ebb2ded004323154f0c50e06ac97',
    'e75cefa01e7d33f724a1b45992ba34acfd26d53d6b1d9ee36bd9a97183f0a170',
    '1e692a26ce7d5a762f1b65a17c382942328eb72bd5b73d506d0f4c7894193dc5',
    '09f65c284455fd3f63d2cc226484e98f62bd51771897e8f6677490a3be795607',
  ]);
});

it.each(kings)('%s keeps the old acts and lands on a marked frame with a grounded heel', async name => {
  const { king, requests } = await open(name);
  expect(requests).toEqual([name, 'stamp/' + name]);
  expect(picture('stamp/' + name).length).toBeLessThan(75 * 1024);
  const base = await castArt(picture(name)), { sheet } = king;
  expect(castWhole(king)).toBe(true);
  expect(king.height).toBeLessThanOrEqual(2048);
  expect(sheet.cells.slice(0, base.sheet.cells.length)).toEqual(base.sheet.cells);
  expect(sheet.clips).toMatchObject(base.sheet.clips);
  expect(king.numbers.subarray(0, base.numbers.length).every((n, i) => n === base.numbers[i])).toBe(true);
  const { frames } = sheet.clips.stamp, mark = sheet.marks.stamp!, plant = mark.plant![0];
  expect(frames.length).toBeGreaterThanOrEqual(28);
  expect(frames.length).toBeLessThanOrEqual(36);
  expect(frames[0][0]).toBe(sheet.rest);
  expect(frames.at(-1)![0]).toBe(sheet.rest);
  for (const army of ['white', 'black'] as const) expect(blocksOf(king, sheet.rest, army)).toEqual(blocksOf(base, base.sheet.rest, army));
  const dots = (index: number) => {
    const [x, y, w, h] = sheet.cells[index];
    return Array.from({ length: h }, (_, row) => {
      const start = (y + row) * king.width + x;
      return Array.from(king.numbers.subarray(start, start + w));
    }).flat();
  };
  const palette = new Set(dots(sheet.rest));
  expect(frames.filter(([, , , ms]) => ms > 45)).toHaveLength(2); // the wind-up and the landing
  let t = 0, strikes = 0;
  for (const [index, x, y, ms] of frames) {
    const [l, top, w, h, pivot, below = 0] = sheet.cells[index];
    expect([x, y, below]).toEqual([0, 0, 0]);
    const drawing = dots(index);
    expect(drawing.every(dot => palette.has(dot))).toBe(true);
    if (name === 'king-mud') {
      expect(drawing.slice(0, w * 13).some(n => n === 9 || n === 10)).toBe(true);
    }
    if (t === plant) {
      strikes++;
      const heel = pivot + mark.footX!;
      expect(heel).toBeGreaterThanOrEqual(0);
      expect(heel).toBeLessThan(w);
      expect(king.numbers[(top + h - 1) * king.width + l + heel]).toBeGreaterThan(0);
    }
    t += ms;
  }
  expect(strikes).toBe(1);
  expect(t).toBeGreaterThanOrEqual(1200);
  expect(t).toBeLessThanOrEqual(1600);
  const player = new CastPlayer(sheet);
  expect(player.act('stamp')).toBe(true);
  expect(player.at('stamp', 0)?.cell).toBe(sheet.rest);
  expect(player.at('stamp', t)?.cell).toBe(sheet.rest);
  expect(player.at('stamp', plant)?.cell).not.toBe(player.at('stamp', plant - 1)?.cell);
});
it.each(['', '?painted=1', '?bar=sword&painted=0'])('leaves the extra stamp off the network with %s', async search => {
  const { requests, king } = await open(kings[0], search);
  expect(requests).toEqual([kings[0]]);
  expect(king.sheet.clips.stamp).toBeUndefined();
});
it('keeps the king and his ordinary cast when the stamp is lost', async () => {
  const { king } = await open(kings[0], '?bar=sword', 'missing');
  expect(king.sheet.clips.stamp).toBeUndefined();
  expect(new CastPlayer(king.sheet).act('power')).toBe(true);
});

it('lets the ordinary power play when the stamp takes too long', async () => {
  const { PAINTED_MS } = await import('./painted');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const answer = open(kings[0], '?bar=sword', 'late');
  await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
  await vi.advanceTimersByTimeAsync(PAINTED_MS);
  const { king } = await answer;
  expect(king.sheet.clips.stamp).toBeUndefined();
  expect(new CastPlayer(king.sheet).act('power')).toBe(true);
});

it.each([[0, true], [4000, false]])('says no after the limit, but not to a page that stood still for %i ms', async (still, no) => {
  const { overdue } = await import('./load'), { PAINTED_MS } = await import('./painted'), say = vi.fn();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  try {
    overdue(say); clock.mockReturnValue(1000 + PAINTED_MS + still); await vi.advanceTimersByTimeAsync(PAINTED_MS);
    expect(say.mock.calls.length > 0).toBe(no);
    await vi.advanceTimersByTimeAsync(1000); expect(say).toHaveBeenCalledTimes(1);
    const other = vi.fn(), stop = overdue(other); clock.mockReturnValue(20_000); await vi.advanceTimersByTimeAsync(PAINTED_MS); stop(); await vi.advanceTimersByTimeAsync(2000); expect(other).not.toHaveBeenCalled();
  } finally { clock.mockRestore(); }
});
