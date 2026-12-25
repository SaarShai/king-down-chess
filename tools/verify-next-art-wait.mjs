// Play on the first board frame while the art is slow or fails.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { assertNoErrors, env, trapErrors } from './lib/checks.mjs';
import { checkRematchKings } from './lib/king-art.mjs';
import { isOn, returning, tile } from './lib/screen-names.mjs';
import { P, R, parseSq, releaseContext, releaseDriver, squareLabel, text } from './lib/release-browser.mjs';

const out = env('PLAYABLE_OUT');
mkdirSync(out, { recursive: true });
const art = /\/(?:interface\/(?:stone-refined-light|computer-king-[^/]+)\.webp|ui\/(?:pieces\/[^/]+\.webp|icons\/[^/]+\.svg|(?:cards|card-faces|hand|emblems|marks|powers)\/[^?]+)|assets\/[^/]+\.webp|docs\/2d-first-pieces\/[^?]+\.webp|character-runtime\/[^?]+)(?:\?.*)?$/;
const rookSheet = /\/(?:assets\/rook-[^/]+|docs\/2d-first-pieces\/rook\/rook)\.webp(?:\?.*)?$/;
const home = new URL('/next.html?board=painted', env('PLAYABLE_URL')).href;
const board = '.play-board-host canvas';
const grid = page => page.getByRole('grid', { name: text.title, exact: true });
const ready = (page, options) => grid(page).and(page.locator(':not([inert])')).waitFor(options);
const square = (page, name, piece) => {
  const index = parseSq(name);
  return grid(page).getByRole('gridcell', { name: squareLabel({ board: { [index]: piece } }, index), exact: true });
};
const state = page => page.locator(board).evaluate(canvas => {
  const ctx = canvas.getContext('2d'), scale = canvas.width / 960;
  const pixel = (x, y) => Array.from(ctx.getImageData(x * scale, y * scale, 1, 1).data);
  return {
    letters: canvas.letters ?? [], images: canvas.images ?? [], frame: canvas.frame ?? 0,
    light: pixel(42, 554), dark: pixel(154, 554),
  };
});

function observeBoard(pieces) {
  localStorage.setItem('kingdown.piece-view', pieces);
  // Count text and images on the real board canvas for each frame.
  const proto = CanvasRenderingContext2D.prototype;
  const board = ctx => ctx.canvas.parentElement?.classList.contains('play-board-host');
  const { clearRect, fillText, drawImage } = proto;
  proto.clearRect = function (...args) {
    if (board(this)) { this.canvas.letters = []; this.canvas.images = []; this.canvas.frame = (this.canvas.frame ?? 0) + 1; }
    return clearRect.apply(this, args);
  };
  proto.fillText = function (letter, ...args) {
    if (board(this) && /^[A-Z]$/.test(letter)) {
      const { e: x, f: y } = this.getTransform();
      this.canvas.letters.push({ letter, x, y });
    }
    return fillText.call(this, letter, ...args);
  };
  proto.drawImage = function (image, ...args) {
    if (board(this) && image instanceof HTMLImageElement) this.canvas.images.push(image.src);
    return drawImage.call(this, image, ...args);
  };
}

async function checkStreamedRook(browser, device) {
  const context = await releaseContext(browser, home, { ...device, colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const driver = releaseDriver(page, home);
  const { promise: holdSheet, resolve: releaseSheet } = Promise.withResolvers();
  const { promise: holdStills, resolve: releaseStills } = Promise.withResolvers();
  let bytes;
  const stream = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': bytes.length, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    response.write(bytes.subarray(0, 60_000));
    void holdSheet.then(() => response.end(bytes.subarray(60_000)));
  });
  await new Promise(resolve => stream.listen(0, '127.0.0.1', resolve));
  try {
    await page.route(rookSheet, async route => {
      bytes ??= await (await route.fetch()).body();
      assert.ok(bytes.length > 60_000, 'the first chunk is only part of the Rook sheet');
      await route.fulfill({ status: 302, headers: { location: `http://127.0.0.1:${stream.address().port}/rook.webp` } });
    });
    await page.route(/\/ui\/pieces\//, async route => { await holdStills; await route.continue(); });
    await page.route(/\/character-runtime\//, route => route.abort());
    await page.addInitScript(() => { try { if (!localStorage.getItem('kingdown.board-style')) localStorage.setItem('kingdown.board-style', 'paper'); } catch {} }); // Paper's figures: Pixel is the default look
    await page.addInitScript(observeBoard, 'figures');
    await page.addInitScript(pattern => {
      localStorage.setItem('kingdown.save', JSON.stringify({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', coords: true, link: null, daily: null, resigned: null, skill: 'beginner', sound: false, pace: 'off' }));
      const sheet = new RegExp(pattern);
      const isSheet = image => sheet.test(image.src);
      window.rookImages = [];
      window.incompleteRookDraws = 0;
      window.Image = class extends Image { constructor() { super(); window.rookImages.push(this); } };
      const { drawImage } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
        if (image instanceof HTMLImageElement && isSheet(image) && !image.complete) window.incompleteRookDraws++;
        return drawImage.call(this, image, ...args);
      };
      const { decode } = HTMLImageElement.prototype;
      const held = new Promise(resolve => { window.releaseRookDecode = resolve; });
      window.rookDecodes = 0;
      HTMLImageElement.prototype.decode = function () {
        if (/\/ui\/pieces\/rook-[wb]\.webp$/.test(this.src)) { window.rookDecodes++; return held.then(() => decode.call(this)); }
        return decode.call(this);
      };
      window.rookSheet = () => window.rookImages.find(isSheet);
    }, rookSheet.source);

    await page.goto(home, { waitUntil: 'domcontentloaded' });
    await driver.continueGame();
    await ready(page);
    await page.waitForFunction(() => { const image = window.rookSheet(); return image?.naturalWidth > 0 && !image.complete; });
    const checkLetters = async () => assert.equal((await state(page)).letters.filter(({ letter }) => letter === 'R').length, 4);
    const rook = square(page, 'a1', R);
    const redraw = async () => {
      const { frame } = await state(page);
      await rook.click();
      await page.waitForFunction(({ board, frame }) => document.querySelector(board).frame > frame, { board, frame });
    };
    await redraw();
    assert.equal(await page.evaluate(() => window.incompleteRookDraws), 0, 'never draw an incomplete sheet into a sprite');
    await checkLetters();
    await page.screenshot({ path: join(out, 'desktop-stream-rook-partial.png') });

    releaseSheet();
    await page.waitForFunction(() => window.rookSheet()?.complete);
    await redraw();
    await checkLetters();
    releaseStills();
    await page.waitForFunction(() => window.rookDecodes >= 2);
    await redraw();
    await checkLetters();
    await page.evaluate(() => window.releaseRookDecode());
    await page.waitForFunction(board => {
      const { letters, images } = document.querySelector(board);
      return !letters.some(({ letter }) => letter === 'R') && ['w', 'b'].every(side => images.filter(src => src.endsWith(`/ui/pieces/rook-${side}.webp`)).length === 2);
    }, board);
    await page.screenshot({ path: join(out, 'desktop-stream-rook-loaded.png') });
    console.log('PASS desktop-stream-rook: letters through partial sheet, full sheet and pending still decode');
  } finally {
    releaseSheet(); releaseStills();
    await context.close();
    await new Promise(resolve => stream.close(resolve));
  }
}

/** The same start with free art: the time from Play until the board takes input, in ms. */
async function freeStart(browser, device, { name, cards, pieces, reducedMotion }) {
  const context = await releaseContext(browser, home, { ...device, colorScheme: 'light', reducedMotion });
  try {
    const page = await context.newPage(), driver = releaseDriver(page, home, name === 'phone');
    await page.addInitScript(() => { try { if (!localStorage.getItem('kingdown.board-style')) localStorage.setItem('kingdown.board-style', 'paper'); } catch {} });
    await returning(page); await page.addInitScript(observeBoard, pieces);
    await page.goto(home, { waitUntil: 'domcontentloaded' }); await driver.openSoloSetup();
    if (await isOn(page, 'cards') !== (cards === 'On')) await (name === 'phone' ? tile(page, 'cards').tap() : tile(page, 'cards').click());
    const start = Date.now(); await driver.startGame(); await ready(page, { timeout: 20_000 });
    return Date.now() - start;
  } finally { await context.close(); }
}

/** Tells a board that waits for its art from a slow machine: does the board open while the art is still held, and how long does the same start take with free art? */
async function whySlow(browser, device, { page, name, cards, pieces, reducedMotion, cells, began }) {
  const opened = await ready(page, { timeout: 20_000 }).then(() => Date.now() - began, () => null);
  const free = await freeStart(browser, device, { name, cards, pieces, reducedMotion }).then(ms => `${ms} ms`, error => `failed: ${String(error).slice(0, 120)}`);
  return `Squares after ${cells} ms, input after ${opened ?? 'more than 25000'} ms while the art is held. The same start with free art: ${free}.`;
}

for (const [name, engine, device] of [
  ['phone', webkit, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }],
  ['desktop', chromium, { viewport: { width: 1280, height: 800 } }],
]) {
  const browser = await engine.launch();
  try {
    // The first game of an engine on a new machine is slow by itself. Measured in WebKit on fresh Linux machines, 26 December: 5.7 to 7.5 s.
    // Every later start took 0.7 to 1.1 s, with held art too. So one start goes before the cases, and its time is only written down.
    console.log(`${name}: the first start on this machine, with free art and no limit: ${await freeStart(browser, device, { name, cards: 'Off', pieces: 'figures', reducedMotion: 'reduce' })} ms`);
    if (name === 'desktop') await checkStreamedRook(browser, device);
    // Run Paper in Chromium at both sizes so the check exercises WebGL.
    if (name === 'desktop') for (const viewport of [{ width: 390, height: 844 }, device.viewport]) await checkRematchKings(browser, viewport);
    for (const cards of ['Off', 'On']) for (const pieces of ['figures', 'symbols']) for (const fault of ['delay', 'failure']) {
      const reducedMotion = cards === 'On' && pieces === 'figures' && fault === 'delay' ? 'no-preference' : 'reduce';
      const context = await releaseContext(browser, home, { ...device, colorScheme: 'light', reducedMotion });
      const label = `${name}-cards-${cards.toLowerCase()}-${pieces}-${fault}`;
      const page = await context.newPage();
      const errors = trapErrors(page);
      const driver = releaseDriver(page, home, name === 'phone');
      const { promise: hold, resolve: release } = Promise.withResolvers();
      let stoneRequests = 0;
      await page.route(art, async route => {
        if (route.request().resourceType() === 'script') return route.continue();
        if (route.request().url().includes('/interface/stone-refined-light.webp')) stoneRequests++;
        if (fault === 'failure') return route.abort();
        await hold; await route.continue();
      });
      await page.addInitScript(() => { try { if (!localStorage.getItem('kingdown.board-style')) localStorage.setItem('kingdown.board-style', 'paper'); } catch {} }); // Paper's stills: Pixel is the default look
      await returning(page);
      await page.addInitScript(observeBoard, pieces);
      const press = locator => name === 'phone' ? locator.tap() : locator.click();
      // WebKit takes no picture while a picture of the page is held back: its fonts are ready only after that.
      const picture = file => name === 'phone' && fault === 'delay' ? null : page.screenshot({ path: join(out, `${file}.png`) });
      try {
        await page.goto(home, { waitUntil: 'domcontentloaded' });
        await driver.openSoloSetup();
        if (await isOn(page, 'cards') !== (cards === 'On')) await press(tile(page, 'cards'));
        const began = Date.now();
        await driver.startGame();
        const cells = Date.now() - began;
        // The limit ends at the board that takes input: the Versus intro (1.8 s with motion) follows it.
        await ready(page, { timeout: 5000 }).catch(() => {});
        const took = Date.now() - began;
        assert.ok(took < 5000, `${label}: the first frame does not wait for the held art (limit: five seconds). ${took < 5000 ? '' : await whySlow(browser, device, { page, name, cards, pieces, reducedMotion, cells, began })}`);
        await page.locator('.play-versus').waitFor({ state: 'hidden', timeout: 5000 });
        assert.ok(await page.locator(board).isVisible(), 'the canvas shows before the board takes input');
        const first = await state(page);
        assert.deepEqual(first.light, [233, 230, 213, 255], 'draw the light square');
        assert.deepEqual(first.dark, [137, 151, 123, 255], 'draw the dark square');
        // Symbols are self-contained SVGs. Figures use letters until their images arrive.
        const visiblePieces = frame => frame.letters.length + (pieces === 'symbols'
          ? frame.images.filter(src => src.startsWith('data:image/svg+xml')).length : 0);
        assert.equal(visiblePieces(first), 32, 'draw every piece without external art');
        assert.ok(stoneRequests, 'the art route applies to the board surface');
        assert.equal(await page.locator('.play-state').textContent(), text.first);
        assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')))).rules.hands[0].length > 0, cards === 'On');
        await picture(label);
        await press(square(page, 'a2', P));
        await press(square(page, 'a3', 0));
        await square(page, 'a3', P).waitFor();
        if (label === 'phone-cards-on-figures-delay') {
          await page.waitForFunction(board => {
            const canvas = document.querySelector(board), scale = canvas.width / 960;
            return canvas.letters.some(({ letter, x, y }) => letter === 'P' && x === 88 * scale && y === 712 * scale);
          }, board);
          await picture(`${label}-move`);
        }
        await press(page.getByRole('button', { name: text.finish, exact: true }));
        await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save')).moves.length > 1);
        if (fault === 'delay') {
          release();
          await page.waitForFunction(({ board, pieces }) => {
            const canvas = document.querySelector(board), images = canvas?.images ?? [];
            const hasPiece = images.some(src => pieces === 'figures'
              ? src.includes('/ui/pieces/') || src.includes('/character-runtime/assets/')
              : src.startsWith('data:image/svg+xml'));
            return hasPiece && images.some(src => src.includes('/interface/stone-refined-light.webp'));
          }, { board, pieces });
          await page.screenshot({ path: join(out, `${label}-loaded.png`) });
        } else {
          assert.equal(await page.locator('.play-fault').count(), 0, 'play continues after the art fails');
          // Effects such as Freeze can draw pieces on a separate canvas.
          assert.ok(visiblePieces(await state(page)) > 0, 'pieces remain visible after the reply');
          const failed = await page.locator('.play-seat-ring img, .play-card img').evaluateAll(images => images.map(img => [img.complete, img.naturalWidth, img.style.visibility]));
          assert.ok(failed.length && failed.every(([complete, width, visibility]) => complete && width === 0 && visibility === 'hidden'), 'failed decorative pictures are hidden');
        }
        assertNoErrors(errors.filter(error => error.startsWith('pageerror:')));
        console.log(`PASS ${label}`);
      } catch (error) {
        await page.screenshot({ path: join(out, `${label}-check-failed.png`) }).catch(() => {}); // held files can hold the picture too: the first error counts
        throw error;
      } finally { release(); await context.close(); }
    }
  } finally { await browser.close(); }
}
