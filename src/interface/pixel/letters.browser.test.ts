import { expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer } from 'vite';

it('keeps the Pixel button box and card lettering while reading text uses the lineup serif', async () => {
  const server = await createServer({
    configFile: false, envDir: false, logLevel: 'error', optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  let browser: Browser | undefined;
  try {
    await server.listen();
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 3 });
    await page.route('**/letters', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
      <style>
        button { display: inline-flex; font: bold 16px serif }
        p, input { font: 14px sans-serif }
        /* The board writes its own font shorthand after skin.css, with one more id. */
        :root:not(#_#_#_#_)[data-gui=pixel][data-one] [data-pxt=t16b]:not(.play-versus *) {
          font: 700 16px/19px 'KD Text 16' !important;
        }
      </style>
      <button id="action"><span data-button-label data-pxt="t16b">Keep playing</span></button>
      <button id="guide" data-pxt="t16b">All pieces<svg width="16" height="16"></svg></button>
      <button class="play-card"><span data-button-label>Freeze</span></button>
      <p>Shadow King wins.</p><input>
      <div data-pxt="no"><input></div><h1 class="play-wordmark">King Down</h1>
      <script type="module">
        import { ready, wear } from '/src/interface/pixel/index.ts';
        await ready();
        const root = document.documentElement;
        root.dataset.gui = 'pixel'; root.dataset.one = ''; root.style.setProperty('--t', '1px');
        for (const button of document.querySelectorAll('#action, #guide')) {
          button.dataset.before = button.getBoundingClientRect().width;
        }
        delete root.dataset.gui;
        wear(true);
      </script>` }));
    await page.goto(server.resolvedUrls!.local[0] + 'letters');
    await page.waitForSelector('#action [data-serif]');
    const check = async () => {
      for (const button of await page.locator('#action, #guide').all()) {
        expect(await button.evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(Number(await button.getAttribute('data-before')), 1);
      }
      const words = await page.locator('#action span, p, body > input').evaluateAll(nodes => nodes.map(el => {
        const { fontFamily, fontWeight, fontSize } = getComputedStyle(el);
        return [fontFamily.split(',')[0], fontWeight, parseFloat(fontSize)];
      }));
      expect(words.map(([face]) => face)).toEqual(Array(words.length).fill('"STIX Two Text"'));
      expect(words[0][1]).toBe('700');
      expect(words[0][2]).toBeGreaterThanOrEqual(14);
      for (const [, weight, size] of words.slice(1)) { expect(weight).toBe('400'); expect(size).toBeGreaterThanOrEqual(16); }
      expect(await page.locator('.play-card span').evaluate(el => getComputedStyle(el).fontFamily)).toContain('KD Text');
      expect(await page.locator('.play-wordmark[data-pxt], [data-pxt=no] input[data-pxt]').count()).toBe(0);
    };
    await check();
    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-one');
      const field = document.createElement('input'); field.id = 'later'; document.body.append(field);
    });
    await page.waitForSelector('#later[data-serif]');
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await check();
    // One selection replaces two labels together. Both must lose their previous size
    // before either gets its new size, and the name beside them must stay untouched.
    const changes = await page.evaluate(async () => {
      const match = document.createElement('section');
      match.className = 'play-game';
      const labels = ['Pawn', 'e2', 'Shadow King'].map(text => {
        const label = document.createElement('span'); label.textContent = text; match.append(label); return label;
      });
      document.body.append(match);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const seen: string[] = [];
      const watch = new MutationObserver(records => {
        for (const { target, oldValue } of records) seen.push((oldValue ? 'clear ' : 'size ') + target.textContent);
      });
      watch.observe(match, { subtree: true, attributeFilter: ['data-pxt'], attributeOldValue: true });
      labels[0].textContent = 'Knight'; labels[1].textContent = 'b1';
      await new Promise(resolve => requestAnimationFrame(resolve));
      watch.disconnect();
      return seen;
    });
    expect(changes).toEqual(['clear Knight', 'clear b1', 'size Knight', 'size b1']);
  } finally {
    await browser?.close();
    await server.close();
  }
}, 30_000);
