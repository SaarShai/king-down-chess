import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

/** A small game: the real history of the shell, a hall with one stone, and a page of two steps on the frame. */
const FIXTURE = `<!doctype html><meta charset="utf-8"><title>Frame</title><style>body{margin:0;background:#000}.play-home{width:718px;height:937px;background:url(/ui/lands/home/hall.webp)}</style>
<div id="app"></div><script type="module">
import { mountShell } from '/src/interface/play/shell.ts';
import { openPage } from '/src/interface/play/page/frame.ts';
document.documentElement.dataset.gui = 'pixel'; history.replaceState(null, '', '#play');
const root = document.querySelector('#app'), log = window.log = [];
const shell = mountShell(root, () => { root.innerHTML = '<section class="play-home" data-hall><h1 tabindex="-1">King Down</h1><button data-stone="learn">Learn</button></section>'; root.querySelector('button').onclick = event => void open(event.currentTarget); });
const layers = { open: shell.openLayer, view: shell.openLayerView, back: shell.backLayerViews, close: shell.closeLayer };
const life = () => { log.push('wakes'); return { drawn() {}, end() { log.push('rests'); } }; };
const lesson = n => ({ life, scene: '/ui/lands/home/hall.webp', words: [{ text: 'Lesson ' + n, as: 'h1', word: { size: 28, x: 460, y: 340, tone: 'ink' } }],
  keys: [{ id: 'back', at: [20, 14, 56, 48], text: 'Back', press: () => page.back() }, { id: 'next', at: [260, 842, 202, 68], text: 'Continue', word: { size: 24, tone: 'gold' }, press: () => { log.push('next ' + n); page.swap(lesson(n + 1), 'leaf'); } }, { id: 'off', at: [478, 842, 206, 68], text: 'Cards', word: { size: 20, tone: 'cold' }, marks: { 'aria-disabled': 'true' }, press: () => log.push('off') }] });
const first = { ...lesson(1), words: [{ text: 'Learn', as: 'h1', word: { size: 34, x: 42, y: 42, anchor: 0, tone: 'silver' } }], keys: [{ id: 'back', at: [20, 80, 56, 48], text: 'Back', press: () => page.back() }, { id: 'open', at: [160, 640, 400, 72], text: 'Continue', word: { size: 32, tone: 'gold' }, press: () => page.go(lesson(1), 'leaf') }] };
let page; async function open(from) { page = window.page = await openPage(first, { name: 'Learn', from, layers, closed: () => log.push('closed') }); log.push(page ? 'open' : 'plain'); }
shell.start(); window.ready = true;
</script>`;

const state = (tab: Tab) => tab.evaluate(() => ({ page: !!document.querySelector('dialog.look-page[open]:not([data-leaving])'), title: document.querySelector('.look-page h1')?.textContent ?? '', focus: (document.activeElement as HTMLElement | null)?.textContent, layer: !!history.state?.layer }));

test('a page of the frame: every way out is one step, the buttons are real, and the focus comes home', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen(); const at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`, browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const context = await browser.newContext({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2 }), tab = await context.newPage(); tab.setDefaultTimeout(60_000); const faults: string[] = []; tab.on('pageerror', error => faults.push(error.message));
      await tab.route('**/frame-fixture*', route => route.fulfill({ contentType: 'text/html', body: FIXTURE }));
      await tab.goto(`${at}/frame-fixture?home=hall`); await tab.waitForFunction(() => (window as { ready?: boolean }).ready);
      const stone = tab.getByRole('button', { name: 'Learn' }), closed = () => tab.waitForFunction(() => !document.querySelector('dialog')), title = (text: string) => tab.waitForFunction(text => document.querySelector('.look-page h1')?.textContent === text, text);
      const outs: [string, () => Promise<unknown>][] = [['Escape', () => tab.keyboard.press('Escape')], ['the key Back', () => tab.getByRole('button', { name: 'Back' }).click()], ['Back of the browser', () => tab.goBack()]];
      for (const [name, out] of outs) {
        await stone.click(); await title('Learn'); expect(await state(tab), name).toMatchObject({ page: true, focus: 'Learn', layer: true });
        await tab.getByRole('button', { name: 'Continue' }).click(); await title('Lesson 1');
        // Another lesson is no further step.
        await tab.getByRole('button', { name: 'Continue' }).click(); await title('Lesson 2'); expect((await state(tab)).focus, name).toBe('Continue');
        await out(); await title('Learn'); expect((await state(tab)).page, name).toBe(true);
        await out(); await closed(); expect(await state(tab), name).toMatchObject({ page: false, focus: 'Learn', layer: false });
      }
      // What moves in a scene begins when the page rests and ends before the next page: never two at once, and nothing goes on when the page is closed.
      const lives = (await tab.evaluate(() => (window as unknown as { log: string[] }).log)).filter(word => word === 'wakes' || word === 'rests'); expect(lives.length).toBeGreaterThan(10); expect(lives.length % 2).toBe(0); expect(lives.every((word, i) => word === (i % 2 ? 'rests' : 'wakes'))).toBe(true);
      // A key that cannot be used does nothing, and its reason is for the reader too.
      await stone.click(); await title('Learn'); await tab.getByRole('button', { name: 'Continue' }).click(); await title('Lesson 1');
      const cards = tab.getByRole('button', { name: 'Cards' }); expect(await cards.isDisabled()).toBe(true); await cards.click({ force: true });
      // What is seen is drawn on true dots: every block of 2 x 2 screen pixels has one colour.
      await tab.waitForTimeout(900); const shot = (await tab.screenshot()).toString('base64');
      expect(await tab.evaluate(async data => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0); const dots = new Uint32Array(pen.getImageData(0, 0, canvas.width, canvas.height).data.buffer); let uneven = 0; for (let y = 0; y < canvas.height; y += 2) for (let x = 0; x < canvas.width; x += 2) { const n = y * canvas.width + x, one = dots[n]; if (dots[n + 1] !== one || dots[n + canvas.width] !== one || dots[n + canvas.width + 1] !== one) uneven++; } return [canvas.width, canvas.height, uneven]; }, shot)).toEqual([1436, 1874, 0]);
      // A phone on its side has no hall: the page goes at once.
      await tab.setViewportSize({ width: 844, height: 390 }); await closed(); await stone.click(); await tab.waitForFunction(() => (window as unknown as { log: string[] }).log.at(-1) === 'plain'); expect((await state(tab)).page).toBe(false);
      expect(await tab.evaluate(() => (window as unknown as { log: string[] }).log.includes('off'))).toBe(false); expect(faults).toEqual([]);
      // Without the switch nothing of it runs.
      await tab.setViewportSize({ width: 718, height: 937 }); await tab.goto(`${at}/frame-fixture`); await tab.waitForFunction(() => (window as { ready?: boolean }).ready); await stone.click(); await tab.waitForFunction(() => (window as unknown as { log: string[] }).log[0] === 'plain'); expect((await state(tab)).page).toBe(false);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 180_000);
