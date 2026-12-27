import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

// No account, service or match controller. Use the actual buttons and their hit areas.
const fixture = `<!doctype html><html data-hall-ui><meta charset="utf-8">
<body data-page="game"><main id="app"><div class="play-game" data-sword data-bar data-ends>
  <section class="play-reader"><section class="play-result" data-online-end>
    <div data-print><h3>You lose</h3><p class="play-result-cause">Checkmate.</p></div>
    <div class="result-next"><button data-kind="main">Accept rematch</button><button>Decline</button></div>
    <button class="play-result-home">Home</button><button class="play-result-review">Look back</button>
    <button class="play-result-new">New game</button><button class="play-result-friend">Add friend</button>
    <button class="result-more">More</button>
  </section></section>
</div></main><script type="module">
import '/src/interface/ui/tokens.css';
import '/src/interface/ui/components.css';
import '/src/interface/play/table-sheets.css';
import '/src/interface/play/hall/messages.css';
import '/src/render/lands/sword.css';
import { matchFit } from '/src/render/lands/fit.ts';
import { onlineEnd } from '/src/interface/play/after/online-end.ts';
import { pageWait } from '/src/interface/play/page-wait.ts';
import { blockedPlayers } from '/src/interface/people/screens/safety.ts';
import { askStrip } from '/src/interface/play/ask-strip.ts';

const game = document.querySelector('.play-game'), result = game.querySelector('.play-result');
const more = result.querySelector('.result-more');
const draw = () => {
  const fit = matchFit(innerWidth, innerHeight, devicePixelRatio);
  const phone = fit.cols === 585;
  game.dataset.matchFit = phone ? 'phone' : 'window';
  game.style.cssText = 'position:relative;--s-to-home-y:' + (phone ? 616 : 763) + 'px;--s-to-home-h:44px;--s-to-next-x:20px;--s-to-next-y:40px;--s-to-next-w:200px;--s-to-next-h:52px';
  onlineEnd(result, phone, fit.lower.dot, -fit.lower.x);
  game.dataset.origin = Math.round(result.querySelector('[data-net=main]').getBoundingClientRect().x - game.getBoundingClientRect().x);
};
more.onclick = () => { more.ariaExpanded = String(more.ariaExpanded !== 'true'); draw(); };
window.addEventListener('resize', draw);
draw();
const key = text => {
  const button = document.createElement('button');
  button.textContent = text; button.onclick = () => { game.dataset.choice = text; };
  return button;
};
window.choices = () => game.append(askStrip('Choose a piece', ['Rook', 'Knight', 'Queen', 'Archer', 'Beast'].map(key), key('Cancel')));
window.waitPage = pageWait('Guide', () => window.waitPage.close());
window.blockList = () => {
  let first = true;
  blockedPlayers({
    onAccountChange: () => () => {},
    record() {
      if (!first) return Promise.resolve({ blocks: [], next_blocks_after: null });
      first = false;
      return new Promise((_, reject) => { window.failRead = () => reject(new Error('Offline')); });
    }
  }, more);
};
</script>`;

test('Home keeps its place through a failure, and different match sizes keep the rematch and choice buttons', async () => {
  const server = await createServer({ envFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const site = 'http://127.0.0.1:' + (server.httpServer!.address() as AddressInfo).port;
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 3 });
      await page.route('**/fixture**', route => route.fulfill({ contentType: 'text/html', body: fixture }));
      const faults: string[] = []; page.on('pageerror', error => faults.push(error.message));
      await page.goto(site + '/fixture?land=on&pixels=one&boards=lower&bar=sword');
      const home = page.locator('.page-wait [data-kind=quiet]');
      await home.waitFor();
      const where = await home.boundingBox();
      await page.evaluate(() => (window as unknown as { waitPage: { failed(): void } }).waitPage.failed());
      expect(await home.boundingBox()).toEqual(where);
      await home.click();
      const game = page.locator('.play-game');
      for (const [width, height, stage] of [[390, 664, 'phone'], [1440, 900, 'window']] as const) {
        await page.setViewportSize({ width, height });
        await page.locator('[data-match-fit=' + stage + ']').waitFor();
        expect(await game.getAttribute('data-origin')).toBe('20');
        const links = page.locator('[data-net=link]');
        expect(await links.allTextContents()).toEqual(['Decline', 'Home', 'Look back', 'More']);
        await page.locator('.result-more').click();
        expect(await links.allTextContents()).toEqual(['New game', 'Add friend', 'More']);
        await page.locator('.result-more').click();
        expect(await page.locator('[data-net=main]').textContent()).toBe('Accept rematch');
      }
      await page.evaluate(() => (window as unknown as { choices(): void }).choices());
      for (let i = 0; i < 2; i++) await page.locator('.ask-next').press('Enter');
      expect(await page.locator('.ask-answer:not([hidden])').count()).toBe(1);
      await page.locator('.ask-answer:not([hidden])').press('Enter');
      expect(await game.getAttribute('data-choice')).toBe('Beast');
      await page.evaluate('window.blockList()');
      const close = page.locator('.people-sheet-close');
      await close.waitFor();
      const before = await close.boundingBox();
      await page.evaluate('window.failRead()');
      await page.getByRole('button', { name: 'Try again' }).waitFor();
      expect(await close.boundingBox()).toEqual(before);
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.getByText('No blocked players.').waitFor();
      expect(await close.boundingBox()).toEqual(before);
      await close.click();
      expect(faults).toEqual([]);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60_000);
