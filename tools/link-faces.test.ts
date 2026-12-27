import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { TRY_PIECES, SCENES } from '../src/interface/finish/scenes';
import { sceneURL } from '../src/interface/finish/route';
import { Game } from '../src/game';
import { ALL_PUZZLES } from '../src/puzzles';
import { SEASON_1 } from '../src/puzzles/season-1';
import { PLAIN_KINGS } from '../src/rules/engine';

const raw = (path: string) => readFileSync(new URL('../public/' + path, import.meta.url));
const html = TRY_PIECES.map(id => raw(id + '.html').toString());
const forward = (page: string) => page.match(/<script>([\s\S]*?)<\/script>/)![1];

it('packs one portrait per piece and the defending King in the small link finish', async () => {
  expect(PLAIN_KINGS[1]).toBe('Shadow');
  const [faces, shadow, coronet] = ['faces', 'shadow', 'coronet'].map(name =>
    readFileSync(new URL('../src/interface/finish/' + name + '.webp', import.meta.url)));
  expect(faces.length + shadow.length + coronet.length).toBeLessThan(40_000);
  expect(await sharp(faces).metadata()).toMatchObject({ format: 'webp', width: TRY_PIECES.length * 88, height: 88 });
  expect(await sharp(shadow).metadata()).toMatchObject({ format: 'webp', width: 360, height: 240 });
  expect(await sharp(coronet).metadata()).toMatchObject({ format: 'webp', width: 116 });
});

it('uses a single script to forward the query and fragment, even on a preview host', () => {
  expect(new Set(html.map(forward)).size).toBe(1);
  for (const page of html) {
    const piece = page.match(/data-piece="([^"]+)"/)![1];
    const href = 'https://preview.test/' + piece + '.html?via=group&try=king&via=friend#one%20turn';
    let target = '';
    runInNewContext(forward(page), {
      URL, document: { documentElement: { dataset: { piece } } },
      location: { href, replace: (url: string) => { target = url; } },
    });
    expect(target).toBe('https://preview.test/next.html?via=group&try=' + piece + '&via=friend#one%20turn');
  }
});

it('gives every scene its own words and picture', () => {
  for (const name of ['og:title', 'og:description', 'og:image']) {
    const pattern = new RegExp('<meta property="' + name + '" content="([^"]+)"');
    expect(new Set(html.map(page => page.match(pattern)![1])).size).toBe(TRY_PIECES.length);
  }
});

it.each(TRY_PIECES)('%s shares its scene and a chat-sized capture outside the game install', async id => {
  const page = html[TRY_PIECES.indexOf(id)], { title } = SCENES[id], prompt = SCENES[id].prompt + ' Chess with new pieces, free in your browser.';
  const path = 'ui/faces-pixel/' + id + '.jpg', picture = raw(path);
  const image = new URL(path, sceneURL(id)).href;
  expect(page).toContain('<html lang="en" data-piece="' + id + '">');
  expect(page).toContain('<title>' + title + '</title>');
  expect(page).toContain('<link rel="canonical" href="https://kingdown.dev/">');
  expect(page).toContain('property="og:url" content="' + sceneURL(id) + '"');
  expect(page).toContain('name="twitter:card" content="summary_large_image"');
  for (const [tag, value] of [['title', title], ['description', prompt], ['image', image]]) {
    for (const attr of ['property="og:', 'name="twitter:']) {
      const prefix = attr + tag + '" content="';
      expect(page.split(prefix)).toHaveLength(2);
      expect(page).toContain(prefix + value + '"');
    }
  }
  expect(picture.byteLength).toBeLessThan(300_000);
  expect(await sharp(picture).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
});

it('gives the Daily its own page and a picture', async () => {
  const page = raw('daily.html').toString(), picture = raw('ui/faces-pixel/daily.jpg');
  for (const tag of [
    'property="og:url" content="https://kingdown.dev/daily.html"', 'property="og:image" content="https://kingdown.dev/ui/faces-pixel/daily.jpg"',
    'name="twitter:image" content="https://kingdown.dev/ui/faces-pixel/daily.jpg"',
    'property="og:title" content="King Down Daily: three new puzzles every day"', 'name="twitter:card" content="summary_large_image"',
    'rel="canonical" href="https://kingdown.dev/"',
  ]) expect(page).toContain(tag);
  let target = '';
  runInNewContext(forward(page), { URL, location: { href: 'https://preview.test/daily.html?via=group', replace: (url: string) => { target = url; } } });
  expect(target).toBe('https://preview.test/next.html?via=group&daily=1');
  expect(picture.byteLength).toBeLessThan(260_000);
  expect(await sharp(picture).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
});

it('asks a true question on the Daily picture, and gives no Daily away', () => {
  // The board of public/ui/faces-pixel/daily.jpg: "Mate in one? Your Beast captures up to three in one turn."
  const fen = '4K1k1/3RSppp/8/8/8/8/8/8 w - - 0 20', game = new Game(), context = game.context, start = context.fromFen(fen);
  const mates = context.legalMoves(start).filter(move => {
    const after = context.makeMove(start, move);
    return context.inCheck(after) && !context.legalMoves(after).length;
  });
  expect(mates.map(move => context.toLan(start, move)).sort()).toEqual(['Se7xf7xg7', 'Se7xf7xg7xh7']);
  const board = fen.split(' ')[0];
  expect([...SEASON_1, ...ALL_PUZZLES].filter(p => p.fen.split(' ')[0] === board).map(p => p.id)).toEqual([]);
});
