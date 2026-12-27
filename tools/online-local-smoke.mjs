/**
 * Run two isolated browsers against the local online stack. Exercise the same
 * controls as a player, including the handoff from Share to the waiting game.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PIDS_PATH = join(ROOT, '.local-online/pids.json');
const DEFAULT_OUT = join(ROOT, '.local-online/smoke');

function resolvePageOrigin() {
  let value = process.env.KINGDOWN_LOCAL_PAGE_URL;
  if (!value) {
    if (!existsSync(PIDS_PATH)) throw new Error('Start the local online stack first.');
    value = JSON.parse(readFileSync(PIDS_PATH, 'utf8')).pageUrl;
  }
  const url = new URL(value);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Use a loopback page.');
  return url.origin;
}

const safe = text => String(text).replace(/https?:\/\/\S+|#join=\S+|[A-Za-z0-9_-]{30,}/g, '[omitted]');
const control = (page, name) => page.getByRole('button', { name, exact: true });
const tap = (page, name) => control(page, name).tap();
const board = page => page.locator('.play-square').evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-label')).sort());
const ready = page => page.locator('.play-game[data-state=ready]:not([data-confirming]) .play-grid:not([inert])').waitFor();
const waiting = page => page.locator('.play-game[data-watching]').waitFor();

async function samePosition(a, b, expected) {
  const [first, second] = await Promise.all([board(a), board(b)]);
  if (first.length !== 64 || ![second, expected].every(position => JSON.stringify(position) === JSON.stringify(first))) {
    throw new Error('The two boards do not show the same 64 squares as the proposed turn.');
  }
}

async function goHome(page) {
  if (!await page.locator('[data-watching], .play-result').first().isVisible()) await tap(page, 'Menu');
  await page.getByRole('button', { name: /^(?:Back to )?home$/i }).tap();
  await page.locator('.home-friend').waitFor();
}

async function stage(page, from, to) {
  await ready(page);
  for (const sq of [from, to]) {
    const index = (Number(sq[1]) - 1) * 8 + sq.charCodeAt(0) - 97;
    await page.locator('.play-square[data-square="' + index + '"]').tap();
  }
  await page.locator('.play-game[data-state=draft][data-can-finish=true]').waitFor();
}

export async function runSmoke() {
  const origin = resolvePageOrigin();
  const entry = origin + '/next.html';
  const outDir = process.env.KINGDOWN_SMOKE_DIR || DEFAULT_OUT;
  mkdirSync(outDir, { recursive: true });
  const stream = createWriteStream(join(outDir, 'smoke.log'));
  const log = line => {
    const stamp = '[' + new Date().toISOString() + '] ' + safe(line);
    console.log(stamp);
    stream.write(stamp + '\n');
  };
  const shot = async (page, name) => {
    // A route or sheet can still cover the next page during its exit animation.
    await page.locator('dialog[open], .shell-departing').first().waitFor({ state: 'hidden' });
    await page.screenshot({ path: join(outDir, name + '.png'), mask: [page.locator('input[readonly]')], animations: 'disabled' });
  };
  const browser = await chromium.launch();
  const errors = [];
  try {
    const pageFor = async label => {
      const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      page.setDefaultTimeout(15000);
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || ['blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort();
      });
      page.on('pageerror', error => errors.push(label + ' page error: ' + safe(error.message)));
      page.on('console', message => { if (message.type() === 'error') errors.push(label + ' console error: ' + safe(message.text())); });
      page.on('response', response => { if (response.status() >= 500) errors.push(label + ' HTTP ' + response.status()); });
      return page;
    };
    const a = await pageFor('test-a'), b = await pageFor('test-b');
    // Keep links inside this run. Never read or replace the system clipboard.
    const copies = [];
    await a.exposeFunction('acceptLocalCopy', value => { if (value.startsWith(entry + '#join=')) copies.push(value); });
    await a.addInitScript(root => {
      if (location.origin !== root) return;
      Object.defineProperty(navigator, 'share', { value: undefined });
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: text => window.acceptLocalCopy(text) } });
    }, origin);
    await a.goto(entry + '?as=test-a', { waitUntil: 'domcontentloaded' });
    await a.locator('.home-friend').tap();
    await tap(a, 'Get invite link');
    await tap(a, 'Continue with Google');
    await a.locator('.online-waiting').waitFor();
    const hash = new URL(a.url()).hash;
    if (!/^#online=[0-9a-f-]{36}$/i.test(hash)) throw new Error('The sender did not enter the new game.');
    const id = hash.slice('#online='.length);
    await tap(a, 'Copy link');
    await a.locator('.online-waiting [role=status]').filter({ hasText: /link copied/i }).waitFor();
    if (copies.length !== 2 || copies[0] !== copies[1]) throw new Error('Copy invalidated the invitation.');
    await shot(a, '01-invite-created-a');
    log('The same invite works after two copies.');

    await b.goto(entry + '?as=test-b' + new URL(copies[0]).hash, { waitUntil: 'domcontentloaded' });
    await tap(b, 'Sign in to join');
    await tap(b, 'Continue with Google');
    await tap(b, 'Join match');
    await Promise.all([ready(b), waiting(a)]);
    if (new URL(b.url()).hash !== hash) throw new Error('The invitation opened a different game.');
    await samePosition(a, b, await board(b));
    log('Both players enter the same game. The friend moves first.');

    const turns = [['e2', 'e4'], ['e7', 'e5'], ['d2', 'd3'], ['d7', 'd6'], ['a2', 'a3'], ['a7', 'a6']];
    let expected;
    for (const [ply, [from, to]] of turns.entries()) {
      const [active, opponent] = ply % 2 ? [a, b] : [b, a];
      await stage(active, from, to);
      expected = await board(active);
      if (!ply) {
        await active.reload({ waitUntil: 'domcontentloaded' });
        await active.locator('.play-game[data-state=draft][data-can-finish=true]').waitFor();
        if (JSON.stringify(await board(active)) !== JSON.stringify(expected)) throw new Error('An unsent move changed on refresh.');
        log('The unsent first turn survives refresh.');
      }
      const start = Date.now();
      await tap(active, 'Send turn');
      await Promise.all([waiting(active), ready(opponent)]);
      const elapsed = Date.now() - start;
      await samePosition(a, b, expected);
      log('Turn ' + (ply + 1) + ' ' + from + ' to ' + to + ' arrived in ' + elapsed + ' ms');
      if (elapsed > 7500) throw new Error('Reply took longer than 7500 ms.');
    }
    await b.reload({ waitUntil: 'domcontentloaded' });
    await ready(b);
    await samePosition(a, b, expected);
    await shot(b, '02-after-reload-b');
    const gameRow = page => page.locator('[data-game="' + id + '"]').first();
    for (const [page, name] of [[a, '03-home-a'], [b, '04-home-b']]) {
      await goHome(page);
      await gameRow(page).waitFor();
      await shot(page, name);
      await gameRow(page).tap();
      await (page === a ? waiting(page) : ready(page));
    }
    await samePosition(a, b, expected);
    log('Both boards and the active player survive reload and Home.');

    await tap(a, 'Menu');
    await tap(a, 'Resign');
    await tap(a, 'Resign');
    for (const [page, result, reason, name] of [[a, 'You lose', 'You resigned.', '05-result-a'], [b, 'You win', 'Your opponent resigned.', '06-result-b']]) {
      await page.locator('.play-result').waitFor();
      if (await page.locator('.play-result-body h3').innerText().then(t => t.toLowerCase()) !== result.toLowerCase() ||
          await page.locator('.play-result-cause').textContent() !== reason) throw new Error('Incorrect result or resignation reason.');
      await shot(page, name);
    }
    // Home keeps results for a day, including ones the player has opened.
    for (const page of [a, b]) {
      await goHome(page);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.home-friend').waitFor();
      await page.locator('.home-settings-btn .profile-portrait').waitFor();
      const row = gameRow(page);
      await row.waitFor({ state: 'attached' });
      if (!await row.isVisible()) await page.locator('.all-games').tap();
      await row.tap();
      await page.locator('.play-result').waitFor();
    }
    if (errors.length) throw new Error(errors.join('\n'));
    log('Both players can reopen the correct result. SMOKE PASSED');
  } finally {
    await browser.close();
    stream.end();
  }
}

await runSmoke().catch(error => {
  console.error(safe(error.message));
  process.exitCode = 1;
});
