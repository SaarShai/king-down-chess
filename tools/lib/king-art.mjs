import assert from 'node:assert/strict';
import sharp from 'sharp';
import { env, shot } from './checks.mjs';

/** The crown badge and foot shadow survive a missing WebGL texture. Check only the body between them. */
export async function checkBodies(page, name) {
  const kings = await page.locator('.play-square[aria-label*=" King"]').evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const px = value => Math.round(value * devicePixelRatio);
    return { label: node.ariaLabel, box: { left: px(x + .30 * width), top: px(y + .20 * height),
      width: px(.30 * width), height: px(.38 * height) } };
  }));
  assert.equal(kings.length, 2);
  const image = sharp(await shot(page, name)).greyscale();
  for (const { label, box } of kings) {
    const pixels = (await image.clone().extract(box).raw().toBuffer()).sort();
    const range = pixels[Math.floor(.97 * pixels.length)] - pixels[Math.floor(.03 * pixels.length)];
    assert.ok(range > 50, `${name}: missing ${label} (body contrast ${range})`);
  }
}

/** Rematch swaps the armies on a live board. The two new Kings are the only uncached figures. */
export async function checkRematchKings(browser, viewport) {
  const url = new URL('/next.html?board=paper', env('PLAYABLE_URL')).href;
  const phone = viewport.width < 700;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
    reducedMotion: 'reduce', deviceScaleFactor: phone ? 2 : 1 });
  const { promise: hold, resolve: fail } = Promise.withResolvers();
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const press = locator => phone ? locator.tap() : locator.click();
    const button = (scope, name) => scope.getByRole('button', { name, exact: true });
    await page.addInitScript(() => {
      localStorage.setItem('kingdown.setup', 'powers');
      localStorage.setItem('kingdown.solo-launch-seen', '1');
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await press(page.locator('.home-hero-new:visible, .home-side-new:visible').first());
    const setup = page.locator('dialog.new-game-panel[open]');
    // The random opponent in setup may have already put a black Spirit in the image cache.
    const opponent = await setup.locator('.setup-figures').getAttribute('data-opponent');
    const mine = opponent === 'spirit' ? 'Frost' : 'Spirit';
    for (const [seat, king] of [['king', mine], ['opponent', 'Shadow']]) {
      await press(setup.locator(`.setup-seat[data-focus="${seat}"]`));
      await press(setup.locator(`.king-choice[data-king="${king}"]`));
      await press(button(setup, 'Done'));
    }
    await press(button(setup, 'Start game'));
    const ready = page.locator('.play-game[data-state="ready"] .play-board-host[data-figures="paper"]');
    await ready.waitFor();
    await press(button(page, 'Menu'));
    await press(button(page, 'Resign'));
    await press(button(page.locator('dialog[open]'), 'Resign'));
    const result = page.locator('.play-result');
    await result.waitFor();
    await page.route('**/ui/pieces/*.webp', async route => { await hold; await route.abort(); });
    const [light, dark] = await Promise.all([
      page.waitForRequest('**/ui/pieces/king-shadow-w.webp'),
      page.waitForRequest(`**/ui/pieces/king-${mine.toLowerCase()}-b.webp`),
      press(button(result, 'Rematch')),
    ]);
    await result.waitFor({ state: 'hidden' });
    await ready.waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.moves.length > 0);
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
