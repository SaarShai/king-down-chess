import assert from 'node:assert/strict';
import sharp from 'sharp';
import { env, shot } from './checks.mjs';
import { AGAIN, choice, done, DOUBLE_TAP, plate, play, returning, showSetup } from './screen-names.mjs';

/**
 * page.screenshot without Playwright's wait for document.fonts.ready. On GitHub that wait never ended after
 * Rematch (next-art-wait, "page.screenshot: Timeout 30000ms", last step "waiting for fonts to load...").
 * The King boxes hold no text, so the fonts cannot change the result; the capture itself is unchanged.
 * PW_TEST_SCREENSHOT_NO_FONTS_READY is Playwright's own switch for that one step. If a later Playwright drops it,
 * the capture only waits for the fonts again. Any face still loading is named in the log.
 */
async function boardPicture(page, name) {
  const loading = await page.evaluate(() => [...document.fonts].filter(face => face.status === 'loading').map(face => `${face.weight} ${face.family}`));
  if (loading.length) console.log(`${name}: fonts still loading: ${loading.join(', ')}`);
  // The switch is process-wide: overlapping captures share it, and the last one to finish restores it.
  if (quiet.count++ === 0) { quiet.before = process.env[QUIET]; process.env[QUIET] = '1'; }
  try { return await shot(page, name); } finally {
    if (--quiet.count === 0) {
      if (quiet.before === undefined) delete process.env[QUIET];
      else process.env[QUIET] = quiet.before;
    }
  }
}
const QUIET = 'PW_TEST_SCREENSHOT_NO_FONTS_READY', quiet = { count: 0, before: undefined };

/** The crown badge and foot shadow survive a missing WebGL texture. Check only the body between them. */
export async function checkBodies(page, name) {
  const kings = await page.locator('.play-square[aria-label*=" King"]').evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const px = value => Math.round(value * devicePixelRatio);
    return { label: node.ariaLabel, box: { left: px(x + .30 * width), top: px(y + .20 * height),
      width: px(.30 * width), height: px(.38 * height) } };
  }));
  assert.equal(kings.length, 2);
  const image = sharp(await boardPicture(page, name)).greyscale();
  for (const { label, box } of kings) {
    const pixels = (await image.clone().extract(box).raw().toBuffer()).sort();
    const range = pixels[Math.floor(.97 * pixels.length)] - pixels[Math.floor(.03 * pixels.length)];
    assert.ok(range > 50, `${name}: missing ${label} (body contrast ${range})`);
  }
}

/** Play again swaps the armies on a live board. The two new Kings are the only uncached figures. */
export async function checkRematchKings(browser, viewport) {
  // Choose two exact kings on the inline setup before testing the paper board's texture cache.
  const url = new URL('/next.html?board=paper&home=plain', env('PLAYABLE_URL')).href;
  const phone = viewport.width < 700;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
    reducedMotion: 'reduce', deviceScaleFactor: phone ? 2 : 1 });
  const { promise: hold, resolve: fail } = Promise.withResolvers();
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const press = locator => phone ? locator.tap() : locator.click();
    const button = (scope, name) => scope.getByRole('button', { name, exact: true });
    await returning(page);
    await page.addInitScript(() => localStorage.setItem('kingdown.setup', 'powers'));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await showSetup(page);
    // The random opponent on Home may have already put a black Spirit in the image cache.
    const mine = /Spirit/.test(await plate(page, 'other').innerText()) ? 'Frost' : 'Spirit';
    for (const [seat, king] of [['own', mine], ['other', 'Shadow']]) {
      await press(plate(page, seat));
      await press(choice(page).locator(`[data-king="${king}"]`).first());
      await press(done(page)); await choice(page).waitFor({ state: 'hidden' });
    }
    await press(play(page));
    const ready = page.locator('.play-game[data-state="ready"] .play-board-host[data-figures="paper"]');
    await ready.waitFor();
    await press(button(page, 'Menu')); await page.waitForTimeout(DOUBLE_TAP);
    await press(button(page, 'Resign')); await page.waitForTimeout(DOUBLE_TAP);
    await press(button(page.locator('dialog[open]'), 'Resign'));
    const result = page.locator('.play-result');
    await result.waitFor();
    await page.route('**/ui/pieces/*.webp', async route => { await hold; await route.abort(); });
    const [light, dark] = await Promise.all([
      page.waitForRequest('**/ui/pieces/king-shadow-w.webp'),
      page.waitForRequest(`**/ui/pieces/king-${mine.toLowerCase()}-b.webp`),
      press(button(result, AGAIN)),
    ]);
    await result.waitFor({ state: 'hidden' });
    await ready.waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.moves.length > 0);
    // The position can be ready while the board is still covered. Keep both textures held until the figures are visible.
    await page.waitForFunction(() => {
      const board = document.querySelector('.play-board');
      return board?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && getComputedStyle(board).opacity === '1';
    }, null, { timeout: 10_000 });
    const name = `rematch-kings-${viewport.width}`;
    await checkBodies(page, name + '-held');
    fail();
    assert.deepEqual(await Promise.all([light.response(), dark.response()]), [null, null]);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await checkBodies(page, name + '-aborted');
    assert.deepEqual(errors, []);
    console.log(`PASS ${name} held and aborted`);
  } finally { fail(); await context.close(); }
}
