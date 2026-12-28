import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { after, before, test } from 'node:test';

let server, origin, browser;
before(async () => {
  server = await createServer({ envFile: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ args: ['--mute-audio', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { await browser?.close(); await server?.close(); });

async function visit(width, height, use, motion = false) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width === 390 ? 3 : 2, reducedMotion: motion ? 'no-preference' : 'reduce', serviceWorkers: 'block' });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await use(page, origin + '/next.html?place=a');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}
const setup = async (page, url) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'New match', exact: true }).click();
  await page.locator('[data-key=play]').waitFor();
};

for (const failure of ['failed', 'pending']) test(`a ${failure} board layer releases the light and leaves a usable board`, async () => {
  await visit(718, 937, async (page, url) => {
    await page.addInitScript(failure => {
      const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(value) {
        if (value.endsWith('/squares.webp')) {
          window.problem = failure;
          if (failure === 'failed') queueMicrotask(() => this.dispatchEvent(new Event('error')));
          return;
        }
        src.set.call(this, value);
      } });
    }, failure);
    await setup(page, url);
    await page.locator('[data-key=play]').click();
    await page.locator('.play-game').waitFor({ state: 'attached' });
    await page.locator('.play-game .play-grid:not([inert])').waitFor({ state: 'attached' });
    // The grid exists during the cold renderer import. Start the decoration budget when scenery mounts.
    await page.locator('.play-game:is([data-land], [data-plain])').waitFor({ state: 'attached' });
    await page.locator('.play-game[data-plain]').waitFor({ state: 'attached', timeout: 6500 });
    assert.equal(await page.evaluate(() => window.problem), failure);
    await page.locator('.first-light').waitFor({ state: 'detached', timeout: 1500 });
    const pawn = page.locator('.play-grid [data-square="12"]');
    assert.equal(await pawn.evaluate(cell => getComputedStyle(cell.closest('.play-game > *')).opacity), '1');
    await pawn.press('Enter');
  }, true);
});

test('the linked puzzle leaves the checkmate explanation and Play clear for the next piece', async () => {
  await visit(390, 844, async (page, url) => {
    await page.goto(url + '&bar=sword&try=guard');
    await page.locator('.play-game[data-tasked=full]').waitFor();
    await page.locator('.play-square[data-square="58"]').click(); // c8
    await page.locator('.play-square[data-square="49"]').click(); // b7
    await page.getByRole('button', { name: 'End turn' }).click();
    const gallery = page.locator('.play-game[data-tasked=full] .finish-gallery');
    await gallery.waitFor();
    const strip = await gallery.boundingBox();
    assert.ok(strip.y >= 0 && strip.y + strip.height <= (await page.locator('.play-board').boundingBox()).y + 1);
    assert.equal(await gallery.getByRole('button').count(), 7);
    await gallery.getByRole('button', { name: 'Try Ogre' }).click();
    await page.locator('.play-game[data-piece-link=ogre]:not([data-finished])').waitFor();
  });
});

test('both Ogre answers on the sword stage a move in compact and tall layouts', async () => {
  await visit(360, 640, async (page, url) => {
    await page.goto(url + '&daily=1&id=the-back-pew');
    const button = name => page.getByRole('button', { name, exact: true });
    for (const [width, height] of [[360, 640], [360, 660], [375, 667], [390, 664], [390, 700], [390, 750], [360, 740], [375, 740], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const answer of ['Push', 'Capture']) {
        await page.locator('.play-square[data-square="42"]').click(); // c6
        await page.locator('.play-square[data-square="49"]').click(); // b7
        await page.locator('.play-game[data-asked]').waitFor();
        assert.ok(await button(answer).isVisible(), `${answer} at ${width}×${height}`);
        await button(answer).click();
        await page.locator('.play-game[data-state=draft]').waitFor();
        await button('Undo').click();
        await page.locator('.play-game[data-state=ready]').waitFor();
      }
    }
  });
});

for (const width of [718, 375]) test(`one press chooses a card after a piece at ${width}px`, async () => {
  await visit(width, width === 718 ? 937 : 667, async (page, url) => {
    await setup(page, url);
    const cards = page.locator('[data-key=cards]');
    if (!await cards.isChecked()) await cards.click();
    await page.locator('[data-key=cards][aria-checked=true]').waitFor();
    await page.locator('[data-key=play]').click();
    await page.locator('.play-grid:not([inert]) [data-square="12"]').press('Enter');
    const hand = page.locator('.play-own > .play-hand');
    assert.equal(await hand.locator('.play-card').count(), 4);
    assert.equal(await hand.locator('.play-card-unavailable').count(), 0);
    assert.equal(await page.locator('.play-game[data-folded]').count(), 0);
    const ready = hand.locator('.play-card[data-not-now=false]').first();
    await ready.click();
    assert.equal(await hand.locator('[aria-pressed=true]').count(), 1);
  });
});

for (const [key, urlPart, choice] of [['clock', '/clock/', 'clock'], ['rival', '/halls/', 'other']]) {
  test(`offline ${key} opens local controls with the same draft`, async () => {
    await visit(718, 937, async (page, url) => {
      await setup(page, url);
      await page.locator('[data-key=cards]').click();
      await page.locator('[data-key=cards][aria-checked=true]').waitFor();
      await page.route(`**${urlPart}*.webp`, route => key === 'rival' ? route.abort() : undefined);
      await page.locator(`[data-key=${key}]`).click();
      await page.locator(`.play-home[data-choice="${choice}"] .home-choice`).waitFor({ timeout: 7000 });
      assert.equal(await page.locator('[data-tile=cards]').getAttribute('data-on'), 'true');
      await page.keyboard.press('Escape');
      await page.locator('.play-home[data-hall]').waitFor();
    });
  });
}

test('a cold first exercise keeps Home until the phone board takes a tap, with no black pose', async () => {
  await visit(390, 844, async (page, url) => {
    await page.addInitScript(() => {
      window.transition = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (keys, ...rest) {
        if (this.matches('.play-home[data-hall]') && JSON.stringify(keys).includes('brightness(0)')) window.transition.push('black Home');
        return animate.call(this, keys, ...rest);
      };
      const sample = () => {
        const home = document.querySelector('.play-home'), game = document.querySelector('.play-game[data-puzzle=learn]');
        if (game && !home) {
          const grid = game.querySelector('.play-grid');
          if (!grid || grid.inert || getComputedStyle(grid.closest('.play-game > *')).opacity === '0') window.transition.push('covered board');
          return;
        }
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.goto(url);
    await page.locator('.play-home [data-stone=play]').click();
    await page.locator('.play-game[data-puzzle=learn] .play-grid:not([inert])').waitFor();
    await page.locator('.play-home').waitFor({ state: 'detached' });
    await page.locator('.play-grid [data-square="35"]').click();
    assert.deepEqual(await page.evaluate(() => window.transition), []);
  }, true);
});

test('a rejected lineup swap puts the piece back without changing the name or adding a message', async () => {
  await visit(718, 937, async page => {
    await page.route('**/lineup-check', route => route.fulfill({ contentType: 'text/html', body: '<main data-hall="e"></main>' }));
    await page.goto(origin + '/lineup-check');
    const result = await page.evaluate(async () => {
      history.replaceState(null, '', '?bar=sword');
      const { layLineup } = await import('/src/interface/play/hall/lineup.ts');
      const { createDraft } = await import('/src/interface/play/new-game.ts');
      const { ready } = await import('/src/interface/play/page/letters.ts');
      await ready();
      const draft = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' }, Math.random, 'BQRGKRNL');
      const home = document.querySelector('main'), changes = [];
      layLineup(home, { draft, friend: false, plain: true, botRandom: true }, next => changes.push(next.draft.back));
      const pieces = home.querySelectorAll('.hall-lineup button'), pen = home.querySelector('canvas').getContext('2d');
      const rail = () => pen.getImageData(0, 130, 718, 61).data;
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      for (let n = 0; n < 240 && !rail().some(Boolean); n++) await frame();
      const before = rail();
      pieces[3].click(); pieces[0].click(); // The Guard must stay beside the King.
      await frame(); await frame();
      const after = rail(), silent = home.querySelector('[role=status]').textContent;
      const held = [...pieces].some(piece => piece.ariaPressed === 'true');
      return { changes, held, silent, intact: before.some(Boolean) && before.every((value, i) => after[i] === value) };
    });
    assert.deepEqual(result, { changes: [], held: false, silent: '', intact: true });
  });
});

test('the painted promotion scroll updates its turn time even with reduced motion', async () => {
  await visit(718, 937, async page => {
    await page.route('**/rise-check', route => route.fulfill({ contentType: 'text/html', body:
      '<main class="play-game"><span class="play-clock"></span><button class="play-square" style="width:64px;height:64px"></button></main>' }));
    await page.goto(origin + '/rise-check');
    await page.evaluate(async () => {
      const { createGameHelp } = await import('/src/interface/play/help/panel.ts');
      const { newPiece } = await import('/src/interface/play/after/new-piece.ts');
      const { tellTimes } = await import('/src/interface/play/clock-times.ts');
      const { Q, R } = await import('/src/rules/engine.ts');
      const { ready } = await import('/src/interface/play/page/letters.ts');
      await ready();
      const game = document.querySelector('main'), square = game.querySelector('button');
      let left = 28000;
      tellTimes(game.querySelector('.play-clock'), () => ({ eachTurn: true, initialMs: 30000, running: true, leftAt: () => left }));
      const help = createGameHelp({ board: game, effects: {
        promotion: (choices, source, first, onPick, onCancel) => newPiece({
          game, square: source, first, side: 'w', title: 'Choose the new piece.', cancel: 'Cancel',
          names: choices.map(choice => choice.name), landed: Promise.resolve(), onLand() {}, onPick, onCancel,
        }),
      } });
      help.openPromotion([{ promo: Q }, { promo: R }], square, 0, () => {});
      help.showTime('0:28', false);
      window.advanceTurn = seconds => { left = seconds * 1000; help.showTime('0:' + seconds, false); };
    });
    await page.waitForFunction(() => document.querySelector('.new-piece canvas').getContext('2d').getImageData(420, 784, 1, 1).data.join() === '201,157,105,255');
    // Let the initial watch and light finish. A late image callback also redraws the scroll.
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('watch-large')));
    await page.evaluate(() => Promise.all([...document.images].map(image => image.decode().catch(() => {}))));
    await page.waitForTimeout(500);
    const changed = await page.evaluate(async () => {
      const pen = document.querySelector('.new-piece canvas').getContext('2d');
      const read = y => pen.getImageData(300, y, 270, 30).data;
      const digits = read(750), question = read(794);
      window.advanceTurn(23);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [read(750).some((value, i) => value !== digits[i]), read(794).some((value, i) => value !== question[i])];
    });
    assert.deepEqual(changed, [true, false]);
  });
});
