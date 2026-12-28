import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

// The real Guide, including its page frame and illustrations. The optional item has no submission route.
const fixture = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<body><script type="module">
  import { hallGuide } from '/src/interface/play/field-guide/hall-guide.ts';
  import { openPage } from '/src/interface/play/page/frame.ts';
  import { ready } from '/src/interface/play/page/letters.ts';
  await ready();
  const extra = location.search.includes('extra');
  const book = hallGuide({section:'Live cards'}, {
    go: (section, entry) => book.update({section, entry}),
    ideas: extra ? { place: kind => ({
      key: {id:'idea', text:'Your '+kind, at:[430,221,134,90], press() { document.title = kind; }},
      paint(pen) { pen.fillStyle = '#edddbb'; pen.fillRect(437,224,120,84); },
    }) } : undefined,
  });
  book.open(await openPage(book.first(), {name:book.name}));
</script>`;

test('the Guide shows one named list, fetches nearby cards and gives the latest choice priority', async () => {
  const server = await createServer({ envDir: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch();
    try {
      const tab = await browser.newPage({ viewport: { width: 1440, height: 789 }, reducedMotion: 'reduce' });
      tab.setDefaultTimeout(8000);
      const url = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/guide-row-test?home=hall`;
      const images: string[] = [], faults: string[] = [];
      tab.on('pageerror', e => faults.push(e.message));
      tab.on('request', r => images.push(new URL(r.url()).pathname));
      await tab.route('**/guide-row-test*', route => route.fulfill({ contentType: 'text/html', body: fixture }));
      await tab.goto(url);
      const list = tab.getByRole('list'), current = list.locator('[aria-current=true]');
      const button = (name: string) => tab.getByRole('button', { name, exact: true });
      await list.waitFor();
      expect(await list.getAttribute('aria-label')).toBe('Cards');
      expect(await list.getByRole('listitem').count()).toBe(11);
      expect(await current.textContent()).toBe('Freeze');
      expect(images.some(path => path.includes('skylift') || path.endsWith('/cards.webp'))).toBe(false);
      const area = (await list.locator('..').boundingBox())!;
      const starts = async () => (await list.boundingBox())!.x;
      const origin = await starts();
      const visible = async () => {
        const rect = (await current.boundingBox())!;
        expect(rect.x).toBeGreaterThanOrEqual(area.x - 1);
        expect(rect.x + rect.width).toBeLessThanOrEqual(area.x + area.width + 1);
      };
      let release!: () => void;
      const delayed = new Promise<void>(resolve => { release = resolve; });
      await tab.route('**/lands/cards/strike.webp', async route => { await delayed; await route.continue(); });
      const first = tab.waitForRequest('**/lands/cards/strike.webp');
      await tab.keyboard.press('ArrowRight'); await first;
      await tab.keyboard.press('ArrowRight');
      await tab.getByRole('heading', { name: 'Flight' }).waitFor();
      const arrived = tab.waitForResponse('**/lands/cards/strike.webp');
      release(); await (await arrived).finished();
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await current.textContent()).toBe('Flight');
      expect(await current.evaluate(el => el === document.activeElement)).toBe(true);
      await button('Next: Sacrifice').click();
      await tab.getByRole('heading', { name: 'Sacrifice' }).waitFor();
      await visible();
      expect(await starts()).toBeLessThan(origin);
      const end = tab.waitForRequest('**/*skylift.webp');
      await tab.mouse.move(area.x + 100, area.y + 30); await tab.mouse.wheel(0, 4000); await end;
      expect(await current.textContent()).toBe('Sacrifice');
      await button('Lift').click(); await tab.getByRole('heading', { name: 'Lift' }).waitFor();
      await visible();
      expect(await tab.locator('[data-key=next]').count()).toBe(0);
      await button('Pieces').click(); await list.filter({ has: button('Pawn') }).waitFor();
      expect(await list.getByRole('listitem').count()).toBe(12);
      expect(await list.locator('..').boundingBox()).toEqual(area);
      await button('Kings').click(); await button('Mercy').click();
      await tab.locator('[data-key="power/Mercy"][aria-pressed=true]').waitFor();
      expect(await current.textContent()).toBe('Spirit King');
      expect(await list.getByRole('listitem').count()).toBe(6);
      await button('Rules').click(); await button('Last row').click();
      await tab.locator('[data-key="Last row"][aria-current=true]').waitFor();
      expect(await list.locator('..').boundingBox()).toEqual(area);
      expect(await list.getByRole('listitem').count()).toBe(3);
      await tab.goto(url + '&extra');
      await list.waitFor();
      expect(await list.getByRole('button').last().textContent()).toBe('Your card');
      await tab.mouse.move(area.x + 100, area.y + 30); await tab.mouse.wheel(4000, 0);
      await button('Your card').click();
      expect(await tab.title()).toBe('card');
      expect(faults).toEqual([]);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 90_000);
