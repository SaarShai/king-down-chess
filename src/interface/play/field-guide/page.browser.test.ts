import type { AddressInfo } from 'node:net';
import guide from 'virtual:field-guide';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

test('the Guide separates its axes and tabs from It does not to Watch to one grid square', async () => {
  const server = await createServer({
    envFile: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    await server.listen();
    const { port } = server.httpServer!.address() as AddressInfo;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 568 } });
      const url = `http://127.0.0.1:${port}/field-guide-test`;
      await page.route(url, route => route.fulfill({ contentType: 'text/html', body: `
        <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
        <body><script type="module">
          import { fieldGuide } from '/src/interface/play/field-guide/page.ts';
          document.body.append(fieldGuide(undefined, undefined, () => {}));
          window.fieldGuide = fieldGuide;
        </script>` }));
      await page.goto(url);

      const limit = page.getByRole('button', { name: 'It does not', exact: true });
      const play = page.getByRole('button', { name: 'Watch', exact: true });
      const grid = page.getByRole('grid');
      const squares = grid.getByRole('button');
      const tabStop = grid.locator('button[tabindex="0"]');
      const corner = grid.getByRole('button', { name: /^c3,/ });
      const rank = corner.locator('.fg-rank'), file = corner.locator('.fg-file');
      expect(await rank.textContent()).toBe('3');
      expect(await file.textContent()).toBe('c');
      const rankBox = (await rank.boundingBox())!, fileBox = (await file.boundingBox())!;
      expect(rankBox.y + rankBox.height).toBeLessThan(fileBox.y);

      await limit.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      expect(await play.evaluate(button => document.activeElement === button)).toBe(true);

      expect(await grid.getByRole('row').count()).toBe(5);
      expect(await grid.getByRole('gridcell').count()).toBe(25);
      expect(await tabStop.count()).toBe(1);
      expect(await grid.locator('button[tabindex="-1"]').count()).toBe(24);
      await page.keyboard.press('Tab');
      expect(await tabStop.evaluate(button => document.activeElement === button)).toBe(true);
      for (const [key, index] of [
        ['Control+Home', 0], ['ArrowUp', 0], ['ArrowLeft', 0], ['ArrowRight', 1],
        ['ArrowDown', 6], ['ArrowUp', 1], ['End', 4], ['ArrowRight', 4], ['ArrowLeft', 3],
        ['Home', 0], ['Control+End', 24],
      ] as const) {
        await page.keyboard.press(key);
        expect(await tabStop.count(), key).toBe(1);
        expect(await squares.nth(index).evaluate(button => [document.activeElement === button, button.tabIndex]), key).toEqual([true, 0]);
      }
      await page.keyboard.press('Shift+Tab');
      expect(await play.evaluate(button => document.activeElement === button)).toBe(true);
      await page.keyboard.press('Tab');
      expect(await squares.nth(24).evaluate(button => document.activeElement === button)).toBe(true);

      const marked = grid.locator('button:has(.fg-marker)');
      for (const key of ['Space', 'Enter']) {
        await limit.focus();
        await page.keyboard.press('Enter');
        await marked.focus();
        expect(await grid.getAttribute('data-frame')).toBe('0');
        await page.keyboard.press(key);
        expect(await grid.getAttribute('data-frame')).toBe('1');
        expect(await tabStop.evaluate(button => document.activeElement === button)).toBe(true);
      }

      expect(await page.getByRole('button', { name: 'Watch the intro' }).count(), 'no film without a host for it').toBe(0);
      const films = await page.evaluate(() => {
        const { fieldGuide } = window as unknown as typeof import('./page');
        let played = 0;
        const book = (focused: boolean) => fieldGuide('piece', 'piece/K', () => {}, () => {}, { focused, onIntro: () => { played++; } });
        const intro = book(false).querySelector<HTMLButtonElement>('.fg-intro')!;
        intro.click();
        return { played, label: intro.getAttribute('aria-label'), words: intro.textContent, focused: book(true).querySelectorAll('.fg-intro').length };
      });
      expect(films).toEqual({ played: 1, label: 'Watch the intro', words: 'Intro', focused: 0 });

      const labels = page.locator('.fg-rail[data-section="piece"] strong');
      expect((await labels.allTextContents()).sort()).toEqual(['Archer', 'Beast', 'Bishop', 'Guard', 'King', 'Knight', 'Maester', 'Ogre', 'Paladin', 'Pawn', 'Queen', 'Rook']);
      // At 320 px the practice page comes first; All pieces opens the directory, and Back returns to the page.
      expect(await labels.filter({ visible: true }).count()).toBe(0);
      await page.getByRole('button', { name: 'All pieces' }).click();
      expect(await labels.filter({ visible: true }).count()).toBe(12);
      await page.getByRole('button', { name: /^Back to / }).click();
      expect(await labels.filter({ visible: true }).count()).toBe(0);

      // Only Watch repeats. A marked square remains a single, immediate step.
      const clock = new Date('2026-12-23T12:00:00Z');
      await page.clock.install({ time: clock });
      await page.clock.pauseAt(new Date(clock.getTime() + 1000));
      const choose = (name: string) => page.getByRole('button', { name, exact: true }).evaluate(b => (b as HTMLButtonElement).click());
      const frame = () => grid.getAttribute('data-frame');
      await choose('It works');
      await choose('Watch');
      await page.clock.runFor(500);
      expect(await frame()).toBe('0');
      await page.clock.runFor(600);
      expect(await frame()).toBe('1');
      expect(await grid.locator('.fg-shot').count()).toBe(1);
      await page.clock.runFor(1500);
      expect(await frame()).toBe('1');
      await page.clock.runFor(600);
      expect(await frame()).toBe('0');
      await choose('Stop');
      await page.clock.runFor(1800);
      expect(await frame()).toBe('0');
      expect(await play.count()).toBe(1);
      await choose('It does not');
      await choose('Watch');
      await page.clock.runFor(1100);
      expect(await frame()).toBe('1');
      await page.clock.runFor(1000);
      expect(await frame()).toBe('2');
      await choose('It works');
      await page.clock.runFor(2300);
      expect(await frame()).toBe('0');
      expect(await play.count()).toBe(1);

      await page.evaluate(() => {
        const { fieldGuide } = window as unknown as typeof import('./page');
        document.body.replaceChildren(fieldGuide('Live cards', 'card/Burn', () => {}));
      });
      await choose('Watch');
      await page.clock.runFor(1000);
      expect(await grid.locator('.fg-trail, .fg-flame').count()).toBe(2);
      await choose('Stop');
      expect(await grid.locator('.fg-trail, .fg-flame, .fg-ghost').count()).toBe(0);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await choose('Watch');
      await page.clock.runFor(3500);
      expect(await frame()).toBe('1');
      expect(await grid.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
      expect(await grid.locator('.fg-trail, .fg-flame').count()).toBe(0);
      expect(await page.getByRole('button', { name: 'Replay' }).count()).toBe(1);

      await page.setViewportSize({ width: 375, height: 667 });
      const pages = guide.entries.map(e => ({ section: e.section === 'piece' ? 'New pieces' : e.section === 'power' ? 'The six Kings' : 'Live cards', id: e.id }));
      pages.push({ section: 'The match', id: 'last-row' });
      const report = await page.evaluate(async pages => {
        const { fieldGuide } = window as unknown as typeof import('./page');
        document.body.style.margin = '0';
        await document.fonts.ready;
        const spills: string[] = [], seen: string[] = [];
        for (const { section, id } of pages) {
          const book = fieldGuide(section, id, () => {}, undefined, { custom: true });
          document.body.replaceChildren(book);
          const more = book.querySelector('details');
          if (more) more.open = true;
          const lines = book.querySelectorAll<HTMLElement>('.fg-headline, .fg-notes dd, .fg-watch p, .clip-lines li');
          if (!lines.length) spills.push(id + ' has no rule');
          for (const line of lines) {
            if (!line.clientWidth) continue;
            const box = line.getBoundingClientRect();
            if (line.scrollWidth > line.clientWidth + 1 || line.scrollHeight > line.clientHeight + 1 ||
                box.x < -1 || box.right > innerWidth + 1) spills.push(id + ' ' + line.textContent);
            if (line.matches('.fg-headline, .clip-lines li')) seen.push(id);
          }
        }
        return { spills, seen: [...new Set(seen)] };
      }, pages);
      expect(report.spills).toEqual([]);
      expect(report.seen).toEqual(pages.map(p => p.id));
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60_000);
