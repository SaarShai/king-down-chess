// The What If line on the result card of the new page (src/interface/play/what-if.ts, week 2 release candidate).
// Real clock: no page.clock. The deciding case: the player's move allows a forced checkmate, Bot Brain mates, and the
// card names that round. Each case checks the reveal time on the card (data-reveal-ms, from the coach's report), the
// time from the card to the line, page errors, coach worker errors and the number of workers. The 4x cases throttle
// the page's processor before the last action, so the reveal runs at a quarter of the speed.
// The portrait cases (390x844): the page starts no coach there (`coachable()` in main.ts). They check that no coach
// chunk loads, that the card has no line and no reveal time, and that the page has one worker at most.
import assert from 'node:assert/strict';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';
import { text } from './lib/release-browser.mjs';

const NEXT = new URL('/next.html?whatif=1', env('PLAYABLE_URL')).href;
const LIMIT_MS = 100;
// A quiet opening of 44 plies (22 player turns), for the reveal that finds the most turns ungraded: resign at once.
const LONG = ['d2-d4', 'c7-c5', 'b2-b3', 'Ng8-f6', 'e2-e3', 'e7-e6', 'h2-h3', 'Bf8-e7', 'Nb1-a3', 'Rh8-f8', 'Qd1-f3', 'Nf6-h5', 'd4-d5', 'Nh5-f6',
  'Rh1-h2', 'c5-c4', 'Bc1-d2', 'h7-h6', 'Qf3-d1', 'Qd8-c7', 'g2-g4', 'Nf6-g8', 'f2-f3', 'Qc7-a5', 'Ke1-e2', 'Nb8-c6', 'Ra1-c1', 'f7-f6',
  'Bf1-g2', 'c4-c3', 'b3-b4', 'Be7-d6', 'h3-h4', 'g7-g5', 'e3-e4', 'b7-b6', 'Rc1-b1', 'Nc6-e5', 'Rb1-b3', 'a7-a6', 'Ke2-f2', 'Ne5-d3', 'Kf2-e3', 'Qa5-a4'];
const PLAIN = { kings: [null, null], hands: [[], []] };
const ALLOWED_MATE = /^What if\? Move 1: Your Knight moves from h5 to f4\. The Shadow King then had a checkmate that you could not stop\.( Better: Your [^.]+\.)?$/;
const CLEAN = /^What if\? No single move turned the match\.$/;
const cases = [
  // Nh5-f4 leaves the back rank open: Ra8-a1 mates. A pawn move (luft) or Nh5-g3 keeps the game.
  { name: 'allowed-mate', size: [1440, 900], rate: 1, fen: 'r5k1/5ppp/8/7N/8/8/5PPP/6K1 w - - 0 1', moves: [['h5', 'f4']], line: ALLOWED_MATE, shot: true },
  { name: 'allowed-mate', size: [1440, 900], rate: 4, fen: 'r5k1/5ppp/8/7N/8/8/5PPP/6K1 w - - 0 1', moves: [['h5', 'f4']], line: ALLOWED_MATE },
  { name: 'allowed-mate', size: [390, 844], rate: 1, fen: 'r5k1/5ppp/8/7N/8/8/5PPP/6K1 w - - 0 1', moves: [['h5', 'f4']], shot: true, portrait: true },
  // A short clean win: one move, checkmate.
  { name: 'clean-win', size: [1440, 900], rate: 1, fen: '7k/6pp/8/8/8/R7/8/6MK w - - 0 1', moves: [['a3', 'a8']], line: CLEAN, plain: false },
  { name: 'clean-win', size: [390, 844], rate: 1, fen: '7k/6pp/8/8/8/R7/8/6MK w - - 0 1', moves: [['a3', 'a8']], plain: false, shot: true, portrait: true },
  // The worst case for the reveal: the coach has graded almost nothing when the game ends.
  { name: 'resign-at-once', size: [1440, 900], rate: 1, back: 'RNBQKBNR', moves: [], resign: true },
  { name: 'resign-at-once', size: [1440, 900], rate: 4, back: 'RNBQKBNR', moves: [], resign: true },
];

const browser = await launch();
const results = [];
try {
  for (const c of cases) {
    const [width, height] = c.size, label = `${c.name} ${width}x${height} ${c.rate}x`;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 900, serviceWorkers: 'block' });
    await context.addInitScript(save => {
      sessionStorage.setItem('kingdown.title-seen', '1');
      localStorage.setItem('kingdown.solo-launch-seen', '1');
      localStorage.setItem('kingdown.save', JSON.stringify(save));
      window.workers = { made: 0, live: 0, most: 0, errors: 0 };
      const Base = window.Worker;
      window.Worker = class extends Base {
        constructor(...args) { super(...args); workers.made++; workers.live++; workers.most = Math.max(workers.most, workers.live); }
        terminate() { workers.live--; return super.terminate(); }
      };
      addEventListener('kingdown-worker-error', () => { workers.errors++; });
      window.whatIfSeen = { frame: 0 };
      const tick = () => { whatIfSeen.frame++; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      new MutationObserver(() => {
        const now = performance.now();
        if (whatIfSeen.cardAt === undefined && document.querySelector('.play-result')) Object.assign(whatIfSeen, { cardAt: now, cardFrame: whatIfSeen.frame });
        if (whatIfSeen.lineAt === undefined && document.querySelector('.play-result-whatif')) Object.assign(whatIfSeen, { lineAt: now, lineFrame: whatIfSeen.frame });
      }).observe(document, { childList: true, subtree: true });
    }, c.back
      ? { back: c.back, fen: '', moves: LONG, white: 'human', black: 'ai', skill: 'club', sound: false, pace: 'normal', rules: PLAIN }
      : { back: '', fen: c.fen, moves: [], white: 'human', black: 'ai', skill: 'club', sound: false, pace: 'normal', ...c.plain === false ? {} : { rules: PLAIN } });
    const page = await context.newPage();
    const errors = trapErrors(page);
    const coachRequests = [];
    page.on('request', request => { if (/what-if-coach/.test(request.url())) coachRequests.push(request.url()); });
    const coachLoaded = c.portrait ? null : page.waitForResponse(response => /what-if-coach/.test(response.url()), { timeout: 30_000 });
    await page.goto(NEXT);
    await page.locator('.home-resume').click();
    await page.getByRole('grid', { name: text.title, exact: true }).waitFor();
    await coachLoaded;
    const throttle = async () => {
      if (c.rate === 1) return;
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: c.rate });
    };
    if (c.resign) {
      await page.getByRole('button', { name: text.menu, exact: true }).click();
      await page.getByRole('button', { name: text.resign, exact: true }).click();
      await throttle();
      await page.locator('dialog[open]').getByRole('button', { name: text.resign, exact: true }).click();
    } else {
      for (const [from, to] of c.moves) {
        await page.getByRole('gridcell', { name: new RegExp(`^${from} `) }).click();
        await page.getByRole('gridcell', { name: new RegExp(`^${to}\\b`) }).click();
      }
      await throttle();
      await page.getByRole('button', { name: text.finish, exact: true }).click();
    }
    const card = page.locator('.play-result');
    await card.waitFor({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300); // the fit runs after the fonts
    const seen = await page.evaluate(() => {
      const card = document.querySelector('.play-result'), line = card.querySelector('.play-result-whatif');
      return {
        line: line?.textContent ?? null, visible: line ? line.checkVisibility() : false, revealMs: Number(card.dataset.whatifRevealMs),
        lineMs: line ? Number(line.dataset.revealMs) : null, graded: Number(card.dataset.whatifGraded), plies: Number(card.dataset.whatifPlies),
        fit: card.dataset.fit ?? '', heading: card.querySelector('h3')?.textContent, ...window.whatIfSeen, workers: window.workers,
      };
    });
    results.push({ label, portrait: !!c.portrait, ...seen });
    console.log(`${label}: ${JSON.stringify({ line: seen.line, visible: seen.visible, revealMs: seen.revealMs, graded: seen.graded, plies: seen.plies, fit: seen.fit,
      cardToLineMs: seen.lineAt != null ? +(seen.lineAt - seen.cardAt).toFixed(1) : null, sameFrame: seen.lineFrame === seen.cardFrame, workers: seen.workers })}`);
    if (c.portrait) {
      assert.deepEqual(coachRequests, [], `${label}: no coach chunk loads`);
      assert.equal(seen.line, null, `${label}: the card has no What If line`);
      assert.ok(Number.isNaN(seen.revealMs), `${label}: the card has no reveal time (${seen.revealMs})`);
      assert.ok(seen.workers.most <= 1, `${label}: at most 1 worker at once (${seen.workers.most})`);
    } else {
      if (c.line) {
        assert.match(seen.line ?? '', c.line, `${label}: the What If line`);
        assert.ok(seen.lineMs < LIMIT_MS, `${label}: data-reveal-ms ${seen.lineMs} < ${LIMIT_MS}`);
        assert.ok(seen.lineFrame === seen.cardFrame || seen.lineAt - seen.cardAt < LIMIT_MS, `${label}: the line comes with the card`);
        assert.ok(seen.visible, `${label}: the line shows on the card`);
      }
      assert.ok(Number.isFinite(seen.revealMs) && seen.revealMs < LIMIT_MS, `${label}: the reveal took ${seen.revealMs} ms`);
      assert.ok(seen.workers.most <= 2, `${label}: at most 2 workers at once (${seen.workers.most})`);
    }
    assert.equal(seen.workers.errors, 0, `${label}: no kingdown-worker-error`);
    if (c.shot) await shot(page, `what-if-${c.name}-${width}x${height}${c.portrait ? '-no-coach' : ''}`);
    assertNoErrors(errors);
    await context.close();
  }
  console.log(`ok what-if: ${results.map(r => r.portrait ? `${r.label} no coach` : `${r.label} reveal ${r.revealMs} ms (${r.graded}/${r.plies} graded)`).join('; ')}`);
} finally {
  await browser.close();
}
