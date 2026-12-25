// Keep content and actions in reach at short screen heights.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertNoErrors, env, insideViewport, launch, noOverlap, noSidewaysScroll, oldBoard, shot, trapErrors } from './lib/checks.mjs';
import { cutText } from './lib/cut-text.mjs';
import { AGAIN, DOUBLE_TAP, LOOK_BACK, NEW_MATCH_ITEM } from './lib/screen-names.mjs';

const mode = process.argv[2];
const sizes = [[375, 812], [320, 568], [852, 393], [768, 1024], [1280, 800], [320, 200]];
if (mode === 'result') sizes.push([1024, 768], [1366, 700], [375, 553], [667, 375], [718, 937], [390, 844]);
// Title measurements after removal of the local-play note. The piece widths follow the pictures of c28aea3a7.
const phonePieces = [[55.11, 47.36], [31.77, 50.55], [25.27, 55.67], [56.05, 61.44], [33.69, 50.55], [35.78, 51.83], [26.28, 46.08], [54.31, 55.03], [41.39, 49.91], [29.36, 42.23], [49.52, 55.67]];
const titleLayout = {
  '375x812': { hero: [344.28, 197.87, 360, 167.06, 196.75, 418.16, 120], text: [46, 343, 59.69], pieces: [...phonePieces, [61.89, 64]] },
  '320x568': { hero: [71.23, -36.91, 307.19, 112.41, 28.52, 128.98, 37.03], text: [46, 288, 103.38], pieces: [...phonePieces, [61.36, 64]] },
  '852x393': {
    hero: [0, -108.83, 330.11, 108.83, 0, 0, 0], text: [71.57, 673.19, 92.88],
    pieces: [[78.47, 68.08], [45.69, 72.69], [36.33, 80.05], [78.47, 88.33], [48.45, 72.69], [51.47, 74.53], [37.8, 66.25], [78.09, 79.12], [59.53, 71.77], [42.2, 60.72], [71.2, 80.05], [78.47, 92.02]],
  },
  '768x1024': {
    hero: [606.97, 313.10, 737.27, 330.28, 372.48, 669.08, 192], text: [64.51, 606.88, 83.72],
    pieces: [[70.2, 61.38], [41.17, 65.52], [32.75, 72.16], [70.2, 79.62], [43.67, 65.52], [46.38, 67.17], [34.06, 59.72], [70.2, 71.33], [53.66, 64.69], [38.05, 54.73], [64.19, 72.16], [70.2, 82.94]],
  },
  '1280x800': {
    hero: [341.47, 108.88, 672, 253.07, 105.88, 737.73, 211.70], text: [96, 903.11, 124.59],
    pieces: [[96.45, 82.88], [55.59, 88.47], [44.22, 97.44], [96.95, 107.52], [58.97, 88.47], [62.64, 90.72], [46, 80.62], [95.05, 96.31], [72.47, 87.36], [51.38, 73.91], [86.67, 97.44], [96.95, 112]],
  },
};
const browser = await launch();
const evidence = [], faults = [];
const check = (value, words) => { try { assert.ok(value, words); } catch (error) { faults.push(error); } };
try {
  // Pixel is the first look; Paper's result has the painted crest.
  for (const look of mode === 'result' ? ['pixel', 'paper'] : ['']) for (const [width, height] of sizes) {
    if (mode === 'result' && height === 200) continue;
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-10-26T12:00:00Z') });
    if (look) await page.addInitScript(look => localStorage.setItem('kingdown.board-style', look), look);
    if (mode !== 'title') await page.addInitScript(mode => {
      sessionStorage.setItem('kingdown.title-seen', '1');
      const fen = mode === 'result' ? '7k/6pp/8/8/8/R7/8/6MK w - - 0 1' : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';
      if (mode === 'result') {
        localStorage.setItem('kingdown.solo-launch-seen', '1');
        Object.defineProperty(navigator, 'canShare', { value: data => data.files?.length === 1 && data.files[0].type === 'image/jpeg' });
        Object.defineProperty(navigator, 'share', { value: async data => {
          window.resultShared = data.text; window.resultFile = [data.files[0].name, data.files[0].size];
          window.resultLink = data.url; window.resultBlob = data.files[0];
        } });
      }
      localStorage.setItem('kingdown.save', JSON.stringify({ back: mode === 'result' ? '' : 'RNBQKBNR', fen, moves: [], white: 'human', black: mode === 'result' ? 'ai' : 'human', sound: false, pace: 'off' }));
    }, mode);
    if (mode === 'result') {
      const errors = trapErrors(page);
      await page.goto(new URL('/next.html', env('PLAYABLE_URL')).href);
      const button = (scope, name) => scope.getByRole('button', { name, exact: true });
      await page.locator('.home-resume').click();
      await page.getByRole('gridcell', { name: /^a3 / }).click();
      await page.getByRole('gridcell', { name: /^a8\b/ }).click();
      await button(page, 'End turn').click();
      const card = page.locator('.play-result');
      await card.waitFor();
      // A box exists from the first frame of the fade. Capture the visible result.
      await page.waitForFunction(() => {
        const result = document.querySelector('.play-result');
        return result && getComputedStyle(result).opacity === '1';
      }, null, { timeout: 5000 });
      await page.evaluate(() => document.fonts.ready);
      // Paper keeps its painted crest. In Pixel the crown of the beaten king falls on the scroll above the board.
      if (look === 'paper') await card.locator('h3.crown-crest > img:not(.crown-victor)').evaluate(image => image.decode());
      const share = button(card, 'Share');
      await share.waitFor();
      assert.equal(await page.locator('.crown-ending').count(), 0, 'reduced motion skips the cinematic');
      assert.equal(await card.evaluate(el => el.getAnimations({ subtree: true }).length), 0, 'the result holds still');
      check(await card.count() === 1 && await card.getByRole('heading', { name: 'You win', exact: true }).isVisible(), `${width}×${height}: one card shows the win`);
      check(await button(card, AGAIN).evaluate(node => node === document.activeElement), `${width}×${height}: Play again takes focus`);
      const layout = await card.evaluate(card => {
        const box = node => node.getBoundingClientRect().toJSON();
        const emblems = [...card.querySelectorAll('.play-result-seal, .kd-paper-diorama, h3.crown-crest > img:not(.crown-victor)')].filter(n => n.checkVisibility());
        const content = card.querySelectorAll('h3, .play-result-cause, .rival-score, .crown-print, .play-result-actions button');
        const crown = !card.querySelector('h3.crown-crest') && !['none', 'normal'].includes(getComputedStyle(card.querySelector('h3'), '::after').content);
        const places = [...card.querySelectorAll('button')].filter(n => n.checkVisibility()).map(n => ({ label: n.querySelector('[data-button-label]')?.firstChild?.textContent.trim() ?? n.textContent.trim(), place: n.dataset.place ?? n.closest('[data-place]')?.dataset.place ?? '', box: box(n) }));
        return { verdict: box(card.querySelector('.play-result-body')), board: box(document.querySelector('.play-grid')), places, emblems: emblems.length + crown,
          parts: [...emblems, ...content].map(node => ({ label: node.textContent.trim() || 'emblem', visible: node.checkVisibility(), box: box(node) })) };
      });
      const inside = (box, edge) => box.top >= edge.top - 1 && box.bottom <= edge.bottom + 1 && box.left >= edge.left - 1 && box.right <= edge.right + 1;
      await shot(page, `${mode}-${look}-${width}x${height}`);
      // The words of the result stand on the scroll above the board (owner, 25 December), and nothing of it covers a square.
      const { verdict, board, places } = layout, clear = box => box.bottom <= board.top + 1 || box.top >= board.bottom - 1 || box.left >= board.right - 1 || box.right <= board.left + 1;
      if (height > width) check(verdict.bottom <= board.top + 1 && verdict.top >= -1, `${width}×${height}: the result stands above the board: ${JSON.stringify([verdict, board])}`);
      check(clear(verdict), `${width}×${height}: the words of the result cover no square`);
      for (const { label, box } of places) check(clear(box) && box.height >= 44, `${width}×${height}: ${label} covers no square and has 44 px: ${JSON.stringify(box)}`);
      check(layout.emblems <= 1, `${width}×${height}: at most one emblem`);
      // One gold button, Play again; Home at the left; everything else on the paper below.
      check(places.filter(({ place }) => place === 'gold').map(({ label }) => label).join() === AGAIN, `${width}×${height}: one gold button, ${AGAIN}`);
      check(places.filter(({ place }) => place === 'left').map(({ label }) => label).join() === 'Home', `${width}×${height}: Home stands at the left`);
      {
        const drift = await card.evaluate(card => {
          const middle = selector => {
            const box = card.querySelector(selector).getBoundingClientRect();
            return box.left + box.width / 2;
          };
          return Math.abs(middle('.play-result-cause') - middle('h3'));
        });
        check(drift < 1, `${width}×${height}: the title and the reason share one middle`);
      }
      const screen = { top: 0, left: 0, right: width, bottom: height };
      for (const part of layout.parts) check(part.visible && inside(part.box, screen), `${width}×${height}: ${part.label} fits on the screen`);
      const names = await card.getByRole('button').evaluateAll(nodes => nodes.map(node => node.querySelector('[data-button-label]')?.firstChild?.textContent.trim() ?? node.textContent.trim()));
      // This first win makes one offer, king powers. Another kind of match starts on Home.
      assert.deepEqual(names.sort(), ['Home', LOOK_BACK, AGAIN, 'Share', 'Try king powers'].sort(), `${width}×${height} first win`);
      const cut = await page.evaluate(cutText);
      check(!cut.length, `${width}×${height}: ${cut.join(', ')}`);
      await noOverlap(page, '.play-result :is(h3, .play-result-cause, .rival-score, .crown-print, .play-result-actions button)');
      await insideViewport(page, '.play-result');
      await noSidewaysScroll(page);
      const saved = await page.evaluate(() => localStorage.getItem('kingdown.save'));
      assert.equal(await page.evaluate(() => window.resultBlob), undefined);
      await share.click();
      assert.equal(await page.evaluate(() => window.resultLink), 'https://kingdown.dev/beast.html');
      const matchesPrint = await share.evaluate(async button => {
        const paint = document.createElement('canvas');
        paint.width = 144; paint.height = 108;
        const ctx = paint.getContext('2d', { willReadFrequently: true });
        const img = button.querySelector('img, canvas');
        if (!img?.checkVisibility()) return false;
        ctx.drawImage(img, 0, 0, 144, 108);
        const small = ctx.getImageData(0, 0, 144, 108).data;
        const file = await createImageBitmap(window.resultBlob);
        const [y, w, h] = file.height > file.width ? [300, 1000, 750] : [106, 640, 480];
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(file, 0, y, w, h, 0, 0, 144, 108);
        file.close();
        const crop = ctx.getImageData(0, 0, 144, 108).data;
        const error = crop.reduce((sum, channel, i) => sum + Math.abs(channel - small[i]), 0) / crop.length;
        return new Set(new Uint32Array(small.buffer)).size > 256 && error < 12;
      });
      check(matchesPrint, `${width}×${height}: Share shows the kneeling king from the file`);
      assert.deepEqual(await page.evaluate(async () => {
        const pic = await createImageBitmap(window.resultBlob);
        const dims = [pic.width, pic.height];
        pic.close(); delete window.resultBlob; delete window.resultLink; delete window.resultFile; delete window.resultShared;
        return dims;
      }), Math.min(width, height) < 600 ? [1080, 1350] : [1200, 630]);
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved);
      await button(card, LOOK_BACK).click();
      await page.waitForTimeout(DOUBLE_TAP); // a control of the review can stand where Look back stood: until then the press is a double tap
      const review = page.locator('dialog.match-replay[open]');
      const replay = button(review, 'Watch the fall');
      await replay.waitFor();
      const controls = '.match-replay :is(button,.match-caption,.match-track)';
      const play = button(review, 'Play from start');
      check(await play.evaluate(node => {
        const label = node.querySelector('[data-button-label]');
        return node.scrollWidth <= node.clientWidth && label.scrollWidth <= label.clientWidth;
      }), `${width}×${height}: Play from start fits beside the step buttons`);
      // After a match the slider and Play stay (owner, round 10). They use the space beside or below the board and leave every square in sight.
      const panel = await review.boundingBox(), grid = await page.locator('.play-grid').boundingBox();
      check(width > height ? panel.x >= grid.x + grid.width - 1 : panel.y >= grid.y + grid.height - 1, `${width}×${height}: the review leaves the board in sight: ${JSON.stringify([panel, grid])}`);
      check(panel.width >= (width > height ? Math.min(340, width - grid.x - grid.width) : Math.min(560, width)) - 24, `${width}×${height}: the review uses the width that it has: ${panel.width}`);
      await insideViewport(page, controls);
      await noOverlap(page, controls);
      assert.ok((await replay.boundingBox()).height >= 44, 'the replay button keeps a full touch target');
      await button(review, 'Previous step').click();
      await replay.click();
      const still = review.locator('.crown-exit[data-still] canvas');
      await still.waitFor();
      assert.equal(await page.locator('.crown-ending').count(), 0, 'the replay respects reduced motion');
      assert.deepEqual(await still.evaluate(c => [c.width, c.height]), height > width ? [1080, 1350] : [1200, 630]);
      await page.keyboard.press('Escape');
      await replay.waitFor();
      assert.equal(await review.locator('.match-slider').inputValue(), '0', 'Escape keeps the selected step');
      assert.ok(await replay.evaluate(el => document.activeElement === el), 'the button gets focus back');
      await replay.click();
      await still.waitFor();
      await page.touchscreen.tap(25, 25);
      await replay.waitFor();
      assert.equal(await review.locator('.match-slider').inputValue(), '0', 'a tap returns to the same step');
      await button(review, 'Back to result').click();
      await card.waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved);
      await button(page, 'Menu').click();
      const menu = page.locator('dialog.game-menu-dialog[open]');
      await button(menu, NEW_MATCH_ITEM).waitFor();
      const [printBox, nextBox] = await Promise.all(['Share result', NEW_MATCH_ITEM].map(name => button(menu, name).boundingBox()));
      assert.ok(printBox.height >= 46 && (printBox.x + printBox.width <= nextBox.x || nextBox.x + nextBox.width <= printBox.x || printBox.y + printBox.height <= nextBox.y || nextBox.y + nextBox.height <= printBox.y),
        'Share result and New match keep their own space in the menu');
      await button(menu, 'Share result').click();
      const picture = menu.locator('.crown-preview canvas');
      await picture.waitFor();
      assert.equal(await page.evaluate(() => window.resultShared), undefined);
      assert.equal(await page.evaluate(() => window.resultBlob), undefined);
      const bytes = await picture.evaluate(c => new Promise(resolve => c.toBlob(blob => resolve(blob.size), 'image/jpeg', .92)));
      assert.deepEqual(await picture.evaluate(c => [c.width, c.height]), [1200, 630]);
      await button(menu, 'Share picture').click();
      await menu.getByText('Shared', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.resultLink), 'https://kingdown.dev/beast.html');
      assert.equal(await page.evaluate(() => window.resultShared), 'I brought down the Shadow King in 1 move. Can you end him in one? Chess with monsters.');
      assert.deepEqual(await page.evaluate(() => window.resultFile), ['king-down-win.jpg', bytes]);
      assertNoErrors(errors);
      evidence.push({ look, width, height, ...layout });
      await context.close();
      continue;
    }
    await page.goto(oldBoard());
    await page.waitForFunction(() => window.view?.ready);
    await page.evaluate(() => window.view.ready());
    await page.evaluate(() => document.fonts.ready);
    if (mode === 'zoom') {
      await page.clock.runFor(100);
      const measure = () => page.evaluate(() => {
        const rect = id => document.getElementById(id).getBoundingClientRect().toJSON();
        return { board: rect('board'), end: rect('end-turn'), menu: rect('menu-btn'), scrollY,
          scrollHeight: document.scrollingElement.scrollHeight,
          canvasWidth: document.querySelector('#board canvas').getBoundingClientRect().width };
      });
      const initial = await measure();
      await shot(page, `${mode}-${width}x${height}`);
      if (height === 200) {
        check(initial.canvasWidth >= 280, '320×200: the board stays usable');
        check(initial.scrollHeight > height, '320×200: the page permits scroll');
        if (initial.scrollHeight > height) {
          await page.mouse.move(width / 2, height / 2);
          await page.mouse.wheel(0, 1000);
          await page.waitForFunction(() => scrollY > 0);
          const scrolled = await measure();
          check(scrolled.end.top >= 0 && scrolled.end.bottom <= height, '320×200: scroll reaches End turn');
          check(scrolled.menu.top >= 0 && scrolled.menu.bottom <= height, '320×200: scroll reaches Menu');
          await shot(page, `${mode}-${width}x${height}-actions`);
          await page.click('#menu-btn');
          await page.locator('#menu-sheet').waitFor({ state: 'visible' });
          await page.keyboard.press('Escape');
          await page.locator('#menu-sheet').waitFor({ state: 'hidden' });
        }
      }
      await noSidewaysScroll(page);
      evidence.push({ width, height, initial, final: await measure() });
      await context.close();
      continue;
    }
    await page.locator('#title-start').waitFor({ state: 'visible' });
    await page.locator('#title-screen img').evaluateAll(images => Promise.all(images.map(image => image.decode().catch(() => {}))));
    await page.clock.runFor(100);
    const measure = () => page.evaluate(() => {
      const dialog = document.getElementById('title-screen');
      const rect = selector => dialog.querySelector(selector).getBoundingClientRect();
      const stage = rect('.title-stage'), floor = rect('.title-floor'), kings = rect('.title-kings'), word = rect('.wordmark');
      return { scrollTop: dialog.scrollTop, scrollHeight: dialog.scrollHeight, height: dialog.clientHeight,
        overflow: getComputedStyle(dialog).overflowY,
        layout: {
          hero: [stage.height, floor.y, floor.width, floor.height, kings.y, kings.width, kings.height],
          text: [parseFloat(getComputedStyle(dialog.querySelector('.wordmark')).fontSize), word.width, word.height],
          pieces: [...dialog.querySelectorAll('.title-lineup img')].map(image => {
            const box = image.getBoundingClientRect();
            return [box.width, box.height];
          }),
        },
        note: dialog.querySelector('[data-account-play]').getBoundingClientRect().toJSON() };
    });
    const initial = await measure();
    await shot(page, `${mode}-${width}x${height}`);
    await noSidewaysScroll(page);
    const expected = titleLayout[`${width}x${height}`];
    if (expected) for (const part of ['hero', 'text', 'pieces']) {
      const actual = initial.layout[part].flat(), baseline = expected[part].flat();
      check(actual.length === baseline.length && actual.every((value, index) => Math.abs(value - baseline[index]) <= 0.02),
        `${width}×${height}: title ${part} matches the login layout; measured ${actual.join(', ')}`);
    }
    check(initial.note.top >= 0, `${width}×${height}: the title starts above its note`);
    if (initial.scrollHeight > initial.height) {
      check(initial.overflow === 'auto', `${width}×${height}: the title permits scroll`);
      if (initial.overflow === 'auto') {
        await page.mouse.move(width / 2, height / 2);
        await page.mouse.wheel(0, 600);
        await page.waitForFunction(() => document.getElementById('title-screen').scrollTop > 0);
        const wheel = await measure();
        check(wheel.note.bottom <= height, `${width}×${height}: wheel scroll shows the note`);
        await page.locator('#title-screen').evaluate(dialog => { dialog.scrollTop = 0; });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: width / 2, y: height - 20 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: width / 2, y: 20 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForFunction(() => document.getElementById('title-screen').scrollTop > 0);
        await cdp.detach();
        await page.locator('#title-screen').evaluate(dialog => { dialog.scrollTop = dialog.scrollHeight; });
        await shot(page, `${mode}-${width}x${height}-scroll`);
      }
    } else check(initial.note.bottom <= height, `${width}×${height}: the full note fits`);
    evidence.push({ width, height, initial, final: await measure() });
    await context.close();
  }
  writeFileSync(join(env('PLAYABLE_OUT'), 'layout.json'), JSON.stringify(evidence, null, 2));
  if (faults.length) throw new AggregateError(faults, 'Layout checks fail');
  console.log(`ok ${mode}: ${evidence.length} sizes; content stays in reach`);
} finally { await browser.close(); }
