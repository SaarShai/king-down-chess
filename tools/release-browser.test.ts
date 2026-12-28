import { EventEmitter } from 'node:events';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { releaseDriver, releaseRequestFailures, releaseSignIn } from './lib/release-browser.mjs';

it('requires all live sign-in choices and limits the two-provider check to the exact staging origin', () => {
  expect(releaseSignIn('https://kingdown.dev/')).toEqual(['google', 'github', 'apple', 'email']);
  expect(releaseSignIn('https://kingdown-staging.vercel.app/')).toEqual(['github', 'email']);
  for (const url of ['http://kingdown-staging.vercel.app/', 'https://kingdown-staging.vercel.app.example.org/', 'http://127.0.0.1:5555/']) {
    expect(releaseSignIn(url)).toEqual(['google']);
  }
});

it.each([true, false])('opens Home only when its action is visible (action present: %s)', async showAction => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = 'http://release-check.test/';
    page.setDefaultTimeout(1_500);
    await page.route('**/poster.webp', () => {}); // Leave the image request pending.
    await page.route(url, route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><img src="/poster.webp">${showAction ? '<div class="play-home"><button class="home-quick">Play</button></div>' : ''}`,
    }));

    const opened = releaseDriver(page, url).openHome();
    if (showAction) await opened;
    else await expect(opened).rejects.toThrow(/locator.waitFor: Timeout 1500ms exceeded/);
    expect(await page.evaluate(() => document.readyState)).toBe('interactive');
  } finally {
    await browser.close();
  }
}, 15_000);

it('reports a film network failure when Home opens', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = 'http://release-check.test/';
    const film = '/interface/reveal/wide.mp4';
    const bad = releaseRequestFailures(page);
    await page.route(`**${film}`, route => route.abort('connectionreset'));
    await page.route(url, route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><video src="${film}"></video><div class="play-home"><button class="home-quick">Play</button></div>`,
    }));

    await Promise.all([
      page.waitForEvent('requestfailed', request => request.url() === new URL(film, url).href),
      releaseDriver(page, url).openHome(),
    ]);
    expect(bad).toEqual([`net::ERR_CONNECTION_RESET ${film}`]);
  } finally {
    await browser.close();
  }
}, 15_000);

it('accepts a cancelled WebKit score change but reports a missing or disconnected track', () => {
  const page = new EventEmitter();
  const bad = releaseRequestFailures(page);
  const url = () => 'http://release-check.test/audio/music/tune-battle.mp3';
  const fail = (errorText: string) => page.emit('requestfailed', { url, failure: () => ({ errorText }) });
  fail('Load request cancelled');
  expect(bad).toEqual([]);
  fail('Connection closed');
  page.emit('response', { url, status: () => 404 });
  expect(bad).toEqual(['Connection closed /audio/music/tune-battle.mp3', '404 /audio/music/tune-battle.mp3']);
});

it('taps each Skip once, after the controls appear and the armies arrive', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(3500);
    await page.setContent(`
      <main class="play-game" data-state="ready">
        <div class="play-opp" style="opacity:0">
          <button class="battle-skip" aria-label="Skip to the battle">Skip</button>
        </div>
        <div role="grid" aria-label="King Down"></div>
      </main>
      <script>
        const game = document.querySelector('main'), strip = game.firstElementChild;
        const skip = strip.firstElementChild, grid = game.lastElementChild;
        window.presses = [];
        skip.onpointerdown = () => {
          const busy = game.hasAttribute('data-waits') || game.querySelector('.kd-muster');
          window.presses.push(busy || getComputedStyle(strip).opacity === '0' ? 'hidden' : skip.ariaLabel);
        };
        skip.onclick = () => {
          if (skip.ariaLabel === 'Skip to the battle') {
            skip.ariaLabel = 'Skip to a full match';
            game.dataset.waits = '';
            setTimeout(() => {
              game.removeAttribute('data-waits');
              const entrance = document.createElement('div');
              entrance.className = 'kd-muster';
              game.append(entrance);
              setTimeout(() => entrance.remove(), 350);
            }, 350);
          } else {
            strip.remove();
            grid.innerHTML = '<div role="gridcell">e2 White Pawn</div>' + '<div role="gridcell">empty</div>'.repeat(63);
          }
        };
        setTimeout(() => strip.style.opacity = '1', 350);
      </script>
    `);

    expect(await releaseDriver(page, 'http://release-check.test/', true).skipToMatch()).toBe(true);
    expect(await page.evaluate('window.presses')).toEqual(['Skip to the battle', 'Skip to a full match']);
  } finally {
    await browser.close();
  }
}, 15_000);
