/** Capture each real starting position at rest, and paint the Daily's link picture. Run with a local game server:
 * node tools/link-faces.mjs --url http://127.0.0.1:5173 --out <preview-directory>
 * Omit --out to update public/. Optional --piece beast limits the capture to one link.
 * Run with --icons alone to pack the link screen's small WebPs from its existing art.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { tsImport } from 'tsx/esm/api';

const { SCENES, TRY_PIECES } = await tsImport('../src/interface/finish/scenes.ts', import.meta.url);
const { sceneURL } = await tsImport('../src/interface/finish/route.ts', import.meta.url);
const { values: { url, piece, out, proof, icons } } = parseArgs({ options: {
  url: { type: 'string' }, piece: { type: 'string' }, out: { type: 'string', default: 'public' }, proof: { type: 'string' },
  icons: { type: 'boolean' },
} });
if (icons) {
  const dir = resolve('src/interface/finish'), tile = 88;
  const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
  const stamps = await Promise.all(TRY_PIECES.map(async (id, i) => ({
    input: await sharp('public/ui/pieces/' + id + '-w.webp').resize(tile, tile, { fit: 'contain', background: transparent }).png().toBuffer(),
    left: i * tile, top: 0,
  })));
  await sharp({ create: { width: tile * stamps.length, height: tile, channels: 4, background: transparent } })
    .composite(stamps).webp({ quality: 81, alphaQuality: 85 }).toFile(join(dir, 'faces.webp'));
  await sharp('docs/2d-first-pieces/king-shadow/fallen.webp')
    .extract({ left: 0, top: 240, width: 360, height: 240 }).webp({ quality: 79, alphaQuality: 60 }).toFile(join(dir, 'shadow.webp'));
  await sharp('public/ui/crown/coronet.webp').resize(116).webp({ quality: 80 }).toFile(join(dir, 'coronet.webp'));
  process.exit(0);
}
const base = new URL(url);
assert(['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname), 'Capture a local build');
if (piece) assert([...TRY_PIECES, 'daily'].includes(piece));

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const picture = id => 'ui/faces/' + id + '.jpg';
/** The pages of the pieces show the Pixel pictures. This tool does not make those, and never writes over them. */
const shown = id => id === 'daily' ? picture(id) : 'ui/faces-pixel/' + id + '.jpg';
/** What each Pixel picture shows, for people who cannot see it. */
const ALT = {
  archer: 'The Archer in King Down shoots an arrow across the board.',
  beast: 'The Beast in King Down jumps on an enemy piece.',
  guard: 'The Guard in King Down stands between a Rook and his King.',
  knight: 'The Knight in King Down in the middle of a jump.',
  maester: 'The Maester in King Down trades places with a Rook.',
  ogre: 'The Ogre in King Down pushes an enemy piece.',
  paladin: 'The Paladin in King Down lands between two enemy pawns in a burst of light.',
};
// The same inline script on every piece page keeps one hash in the site's script policy.
function landing(id) {
  const daily = id === 'daily', scene = daily ? {
    title: 'King Down Daily: three new puzzles every day',
    prompt: 'Warm-up, Tactic and Crown. Can you solve all three?',
  } : SCENES[id];
  const title = escape(scene.title), prompt = escape(scene.prompt);
  const self = daily ? 'https://kingdown.dev/daily.html' : sceneURL(id);
  const image = new URL(shown(id), self).href;
  const alt = daily ? 'Three wax seals, numbered one to three, for the King Down Daily Puzzles.'
    : ALT[id];
  return `<!doctype html>
<html lang="en"${daily ? '' : ` data-piece="${id}"`}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="canonical" href="https://kingdown.dev/">
  <meta name="description" content="${prompt}">
  <meta property="og:site_name" content="King Down">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${self}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${prompt}">
  <meta property="og:image" content="${image}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${alt}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${prompt}">
  <meta name="twitter:image" content="${image}">
  <meta name="twitter:image:alt" content="${alt}">
  <script>
    const game = new URL(location.href);
    game.pathname = '/next.html';
    game.searchParams.set(${daily ? "'daily', '1'" : "'try', document.documentElement.dataset.piece"});
    location.replace(game.href);
  </script>
</head>
<body>${daily ? '<a href="/next.html?daily=1">Play the Daily Puzzles</a>' : `<a href="/next.html?try=${id}">Play the ${scene.name}</a>`}</body>
</html>
`;
}

async function capture(browser, id) {
  const page = await browser.newPage({ viewport: { width: 640, height: 1160 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  try {
    await page.goto(new URL('/next.html?try=' + id, base).href);
    const board = page.locator('.play-game[data-piece-link="' + id + '"] .play-board');
    await board.locator('.play-grid:not([inert]) [aria-selected="true"]').first().waitFor({ state: 'attached' });
    await page.waitForFunction(() => {
      const board = globalThis.__kdPaperBoard;
      if (!board || board.busy() || board.intro?.running?.()) return false;
      const draws = board.stats.draws;
      if (draws !== window.lastDraw) {
        window.lastDraw = draws;
        window.drawerAt = performance.now();
      }
      return performance.now() - window.drawerAt > 800;
    });
    return await board.screenshot({ animations: 'disabled' });
  } finally { await page.close(); }
}

async function compose(page, id, frame) {
  // Show the action up close. Four positions need the entire first or eighth rank.
  const framing = {
    beast: 'left: 38px; width: 1230px; top: -72px;',
    knight: 'left: -130px; width: 1360px; top: -87px;',
    guard: 'left: 365px; width: 1770px; top: -103px;',
  }[id] ?? 'right: 0; width: 718px; top: -39px;';
  const poster = `<!doctype html><meta charset="utf-8"><base href="${base.origin}/">
    <style>
      @font-face { font-family: Cinzel; src: url('/fonts/cinzel-latin.woff2'); font-weight: 400 900; }
      body { margin: 0; background: #081e25 url('/interface/dusk.webp') -458px -338px / 1680px auto; }
      img, div { position: absolute; }
      .table { inset: 0; mask-image: linear-gradient(to right, transparent 41%, black 47%); }
      .board { ${framing} }
      .shade { inset: 0; background: linear-gradient(90deg, transparent 33%, #071d2480 40%, transparent 48%),
        linear-gradient(to top, #061920 3%, transparent 36%); mask-image: linear-gradient(90deg, black 36%, transparent 49%); }
      .logo { width: 285px; top: 20px; left: 125px; filter: drop-shadow(1px 6px 6px #061419cd); }
      .hero { width: 408px; height: 399px; object-fit: contain; top: 192px; left: 63px;
        filter: drop-shadow(4px 7px 8px #081822aa); }
      .name { left: 0; bottom: 0; width: 535px; text-align: center; color: #ffe6a3;
        background: radial-gradient(ellipse at bottom, #071920 29%, #071920de 50%, transparent 72%); padding-top: 84px;
        font: 800 64px/1.65 Cinzel; text-shadow: 0 4px 3px #06191e; letter-spacing: 4px; }
    </style>
    <div class="table"><img class="board" src="data:image/png;base64,${frame.toString('base64')}"></div>
    <div class="shade"></div>
    <img class="logo" src="/interface/title.svg">
    <img class="hero" src="/ui/pieces/${id}-w.webp">
    <div class="name">${SCENES[id].name.toUpperCase()}</div>`;
  return shoot(page, id, poster);
}

/** The Daily's link picture: the three seals and no position, so it gives nothing of any day away. */
async function composeDaily(page) {
  const poster = `<!doctype html><meta charset="utf-8"><base href="${base.origin}/">
    <style>
      @font-face { font-family: Cinzel; src: url('/fonts/cinzel-latin.woff2'); font-weight: 400 900; }
      body { margin: 0; background: #081e25 url('/interface/dusk.webp') -458px -338px / 1680px auto; }
      img, div, canvas { position: absolute; }
      .shade { inset: 0; background: radial-gradient(ellipse 62% 44% at 50% 56%, #071920d9 20%, #07192080 60%, transparent 100%),
        linear-gradient(to top, #061920 4%, transparent 40%); }
      .logo { width: 300px; top: 14px; left: 450px; filter: drop-shadow(1px 6px 6px #061419cd); }
      .thread { left: 150px; width: 900px; top: 351px; height: 3px;
        background: linear-gradient(90deg, transparent, #d9a85a 18%, #ffe6a3 50%, #d9a85a 82%, transparent); }
      canvas { inset: 0; width: 1200px; height: 630px; }
      .name { left: 0; bottom: 20px; width: 1200px; text-align: center; color: #ffe6a3;
        font: 800 66px/1.4 Cinzel; text-shadow: 0 4px 3px #06191e; letter-spacing: 6px; }
    </style>
    <div class="shade"></div>
    <img class="logo" src="/interface/title.svg">
    <div class="thread"></div>
    <canvas width="1200" height="630"></canvas>
    <div class="name">DAILY PUZZLES</div>`;
  return shoot(page, 'daily', poster, paintSeals);
}

/** Three gold wax seals in a row, lit from the top left like the pieces. Runs in the poster page. */
async function paintSeals() {
  await document.fonts.load('800 64px Cinzel');
  const ctx = document.querySelector('canvas').getContext('2d');
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const disc = (x, y, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  const lit = (x, y, r, ...stops) => {
    const g = ctx.createRadialGradient(x - r * .4, y - r * .45, r * .05, x, y, r * 1.15);
    stops.forEach((colour, i) => g.addColorStop(i / (stops.length - 1), colour));
    return g;
  };
  ['I', 'II', 'III'].forEach((numeral, i) => {
    const x = 330 + i * 270, y = 352, r = 108;
    // The pressed blob has an uneven, rounded edge.
    const edge = Array.from({ length: 18 }, (_, k) => {
      const turn = (k + random() * .5) / 18 * Math.PI * 2, reach = r * (.95 + random() * .13);
      return [x + Math.cos(turn) * reach, y + Math.sin(turn) * reach];
    });
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    ctx.save();
    ctx.shadowColor = 'rgba(2,12,17,.7)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 14;
    ctx.fillStyle = lit(x, y, r, '#ffe7ab', '#d29640', '#7d4a17');
    ctx.beginPath(); ctx.moveTo(...mid(edge.at(-1), edge[0]));
    edge.forEach((point, k) => ctx.quadraticCurveTo(...point, ...mid(point, edge[(k + 1) % edge.length])));
    ctx.fill();
    ctx.restore();
    // The stamp leaves a raised lip around a sunken face.
    disc(x + 3, y + 4, r * .76, 'rgba(255,236,180,.75)');
    disc(x - 2, y - 3, r * .76, 'rgba(86,48,12,.75)');
    disc(x, y, r * .73, lit(x, y, r * .9, '#eabb62', '#c5893a', '#9a601f'));
    const stamp = (dx, dy, colour) => {
      ctx.fillStyle = colour; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (i < 2) { ctx.font = '800 66px Cinzel'; ctx.fillText(numeral, x + dx, y + 4 + dy); return; }
      ctx.font = '800 36px Cinzel'; ctx.fillText(numeral, x + dx, y + 36 + dy);
      ctx.beginPath();
      [[-38, 6], [-46, -34], [-19, -16], [0, -48], [19, -16], [46, -34], [38, 6]].forEach(([px, py], k) => ctx[k ? 'lineTo' : 'moveTo'](x + px + dx, y + py + dy));
      ctx.fill();
    };
    stamp(1, 3, 'rgba(255,233,170,.85)');
    stamp(0, 0, '#4a2a0b');
  });
}

async function shoot(page, id, poster, paint) {
  await page.setContent(poster);
  if (paint) await page.evaluate(paint);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode()));
  });
  // Chat previews are JPEGs. The game and the offline worker never fetch them.
  const jpg = await page.screenshot({ type: 'jpeg', quality: 92 });
  assert(jpg.length < 300_000, id + ' preview is too large');
  return jpg;
}

await mkdir(resolve(out, 'ui/faces'), { recursive: true });
if (proof) await mkdir(proof, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const captures = new Map();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const canvas = new URL('/preview.html', base).href;
  await page.route(canvas, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(canvas);
  for (const id of piece ? [piece] : [...TRY_PIECES, 'daily']) {
    captures.set(id, id === 'daily' ? await composeDaily(page) : await compose(page, id, await capture(browser, id)));
  }
} finally { await browser.close(); }

// Writing to public/ reloads a development server. Finish all captures first.
for (const [id, jpg] of captures) {
  await writeFile(join(out, picture(id)), jpg);
  await writeFile(join(out, id + '.html'), landing(id));
  if (proof) await sharp(jpg).png().toFile(join(proof, id + '.png'));
  console.log(id, jpg.length);
}
