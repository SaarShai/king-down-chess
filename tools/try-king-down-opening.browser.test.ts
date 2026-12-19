// The opening in the Try King Down Start study (prototypes/try-king-down/games/start.html):
// its goal, its finish screens and its steady Bot.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import type { Browser, Page } from 'playwright';
import { launch } from './lib/checks.mjs';

const marker = '  var match;\n';
let browser: Browser, html: string;
beforeAll(async () => {
  const page = await readFile('prototypes/try-king-down/games/start.html', 'utf8');
  expect(page.split(marker)).toHaveLength(2);
  html = page.replace(marker, `${marker}  window.__study = { open: () => start({ opening: true, frost: false }), get match() { return match; }, render: () => render() };\n`);
  browser = await launch({ headless: true });
});
afterAll(async () => { await browser?.close(); });

async function opening(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.setContent(html);
  await page.evaluate(() => (window as any).__study.open());
  (page as any).errors = errors;
  return page;
}
const panel = (page: Page) => Promise.all([page.locator('h1').first().innerText(), page.locator('.what .subline').first().innerText()]);

it('states the goal and counts turns and material', async () => {
  const page = await opening();
  try {
    expect(await panel(page)).toEqual(['Opening', 'Get at least 3 points ahead within 10 turns. Your lead must hold after the Bot replies. Try e2 to e4.']);
    for (const square of ['g1', 'f3']) await page.locator(`[data-sq="${square}"]`).click();
    await page.locator('[data-do="commit"]').first().click();
    await expect.poll(() => panel(page), { timeout: 5000 }).toEqual(['Turn 2 of 10', 'You are even. Goal: at least 3 points ahead after the Bot replies.']);
    expect((page as any).errors).toEqual([]);
  } finally { await page.close(); }
});

it('ends with Goal reached when the player is at least 3 points ahead after the Bot replies', async () => {
  const page = await opening();
  try {
    const before = await page.evaluate(() => {
      const { match } = (window as any).__study;
      match.turns.push(match.game.history.length);
      match.game.play(match.game.legal.find((m: any) => !m.captures.length && !m.power && !m.pass));
      match.game.pos.board[57] = 0;
      return { over: match.goalOver, balance: match.balance };
    });
    expect(before).toEqual({ over: false, balance: 3 });
    await page.evaluate(() => {
      const { match, render } = (window as any).__study;
      match.game.play(match.game.legal.find((m: any) => !m.captures.length && !m.power && !m.pass));
      render();
    });
    expect(await panel(page)).toEqual(['Goal reached!', 'You were 3 points ahead after the Bot replied on turn 1.']);
    expect(await page.locator('[data-do="restart"]').innerText()).toContain('Play again');
  } finally { await page.close(); }
});

it('ends with Time’s up after ten turns without a 3-point lead', async () => {
  const page = await opening();
  try {
    const nine = await page.evaluate(() => {
      const { match } = (window as any).__study;
      for (let i = 0; i < 9; i++) match.turns.push(0);
      return match.goalOver;
    });
    expect(nine).toBe(false);
    const state = await page.evaluate(() => {
      const { match, render } = (window as any).__study;
      match.turns.push(0);
      render();
      return { over: match.goalOver, won: match.goalWon, open: match.open, draw: match.draw };
    });
    expect(state).toEqual({ over: true, won: false, open: false, draw: false });
    expect(await panel(page)).toEqual(['Time’s up', 'After 10 turns you are even. The goal was at least 3 points ahead after the Bot replies.']);
  } finally { await page.close(); }
});

it('keeps the opening Bot from leaving the piece it moves where the player can win it', async () => {
  const page = await opening();
  try {
    const reply = await page.evaluate(() => {
      const { match } = (window as any).__study;
      match.game.load(match.game.context.fromFen('4k3/8/2n5/8/3P4/4P3/8/4K3 b - - 0 1'));
      const move = match.chooseReply();
      return match.game.context.toLan(match.game.pos, move);
    });
    expect(reply).not.toBe('Nc6xd4');
  } finally { await page.close(); }
});
