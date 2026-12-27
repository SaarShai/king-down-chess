import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

/** A page with one button that opens the hanging menu, and one that asks a question. */
const FIXTURE = `<!doctype html><meta charset="utf-8"><title>Cloth</title><button id="menu">Open</button><button id="ask">Ask</button><script type="module">
import { clothMenu, clothQuestion } from '/src/interface/play/after/cloth.ts';
import { ready } from '/src/interface/play/page/letters.ts';
await ready(); const log = window.log = [], say = text => () => log.push(text), last = { text: 'Resign', press: say('resign') };
document.querySelector('#menu').onclick = () => { const menu = window.menu = clothMenu({ title: 'Menu', close: 'Close menu', shut: () => menu.element.close(), rows: [{ text: 'Guide', press: say('guide') }, { text: 'Offer draw' }, { text: 'Home', press: say('home') }],
  switches: [{ text: 'Sound', on: true, set: on => log.push('sound ' + on) }, { text: 'Music', on: false, set: () => {} }, { text: 'Voices', on: false, set: () => {} }], more: { text: 'More settings', press: say('more') }, last }); document.body.append(menu.element); menu.element.showModal(); menu.open(); };
document.querySelector('#ask').onclick = event => { const ask = clothQuestion({ title: 'Leave the match?', stay: 'Stay', go: 'Leave', onGo: say('left') }); document.body.append(ask.element); ask.element.addEventListener('kd-before-close', say('first')); ask.open(event.currentTarget); };
window.allow = () => window.menu.show({ rows: [{ text: 'Guide' }, { text: 'Offer draw', press: say('draw') }, { text: 'Home' }] }); window.ready = true;
</script>`;
const log = (tab: Tab) => tab.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
const cloths = (tab: Tab, n: number) => tab.waitForFunction(n => document.querySelectorAll('.after-cloth-stage > canvas:not(.after-cloth-dark)').length === n, n);

test('the hanging cloth: real buttons, a row that waits, a switch, one question with two answers', { timeout: 60_000 }, async () => {
  const server = await createServer({ configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, plugins: [{ name: 'cloth', configureServer(s) { s.middlewares.use((request, response, next) => { if (request.url?.split('?')[0] !== '/cloth.html') { next(); return; } response.setHeader('Content-Type', 'text/html'); response.end(FIXTURE); }); } }] });
  const browser = await chromium.launch();
  try {
    await server.listen(); const tab = await browser.newPage({ viewport: { width: 718, height: 937 } }), key = (name: string) => tab.getByRole('button', { name, exact: true });
    await tab.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/cloth.html`); await tab.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
    await key('Open').click(); await cloths(tab, 1);
    expect(await tab.getByRole('dialog').getAttribute('aria-labelledby')).toBe('after-cloth-title');
    expect(await tab.locator('dialog button').evaluateAll(all => all.map(one => one.getAttribute('aria-label') ?? one.textContent))).toEqual(['Close menu', 'Guide', 'Offer draw', 'Home', 'Sound', 'Music', 'Voices', 'More settings', 'Resign']);
    for (const box of await tab.locator('dialog button').evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON() as DOMRect))) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    // A row that cannot be chosen now does nothing; when it can, it does.
    await key('Offer draw').click({ force: true }); expect(await log(tab)).toEqual([]);
    await tab.evaluate(() => (window as unknown as { allow(): void }).allow()); await key('Offer draw').click(); expect(await log(tab)).toEqual(['draw']); expect(await key('Resign').count()).toBe(0);
    const sound = tab.getByRole('switch', { name: 'Sound' }); expect(await sound.getAttribute('aria-checked')).toBe('true'); await sound.click(); expect(await sound.getAttribute('aria-checked')).toBe('false'); expect(await log(tab)).toEqual(['sound false']);
    await key('Close menu').click(); await cloths(tab, 0); expect(await tab.locator('.after-cloth-stage').count()).toBe(0);
    // The question begins on the answer that keeps the match, and Escape means the same.
    await key('Ask').click(); expect(await tab.evaluate(() => document.activeElement?.textContent)).toBe('Stay'); await tab.keyboard.press('Escape'); await cloths(tab, 0); expect(await log(tab)).toEqual(['first']); expect(await tab.evaluate(() => document.activeElement?.id)).toBe('ask');
    await key('Ask').click(); await key('Leave').click(); await cloths(tab, 0); expect(await log(tab)).toEqual(['first', 'left']);
  } finally { await browser.close(); await server.close(); }
});
