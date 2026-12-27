// Check the play scenes at four portrait and desktop sizes, four compact landscape sizes (game screen; at 667x375 and 568x320 the new-game panel too) and two text scales. Find cut and split text, horizontal
// viewport and scroll box overflow, reader text and controls that a scroll box hides at rest, overlap, card names that another card covers, controls that cannot take a tap, and network requests.
// The page is in a build only with KINGDOWN_TEST_PAGES=1:
//   npm run check:browser play-scenes (the runner sets it for this check)
// Check the result sheet at eight sizes and three text sizes.
// Save pictures of faults, 320x568 at 150%, and 390x844 and 1280x800 at 100% in PLAYABLE_OUT.
// Each CI part runs a group of viewports. A local run with no part checks every group.
import assert from 'node:assert/strict';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';
import { cutText } from './lib/cut-text.mjs';
import { pauseClock } from './lib/page-clock.mjs';

const gameScreen = scene => /^(online|solo)-/.test(scene);
const withPanel = scene => gameScreen(scene) || ['new-game', 'setup-both', 'setup-powers', 'setup-bot', 'setup-clock', 'setup-friend'].includes(scene);
// home-games, home-results, home-claim: the landscape Home (667x375, 844x390) splits its actions column between the name and the status of a game row.
const homeRows = scene => ['home-games', 'home-results', 'home-claim'].includes(scene);
const SIZES = [[320, 568], [360, 640], [390, 844], [667, 375, scene => withPanel(scene) || homeRows(scene)], [568, 320, withPanel], [736, 414, gameScreen], [900, 600, gameScreen], [844, 390, homeRows], [718, 937, withPanel], [1280, 800]], SCALES = [100, 150];
const ROLES = ['button', 'link', 'switch', 'radio', 'checkbox', 'tab', 'menuitem', 'option', 'slider', 'textbox', 'combobox'];
const SENTINEL = 'kingdown-scene-sentinel';
const groups = {
  1: ['320x568', '360x640', '1024x768', '1440x900'],
  2: ['390x844', '568x320', '844x390'],
  // The runner is 2.5 times slower than the Mac. There 1280x800 took 394 of the job's 840 seconds, so 718x937 (90 s on the Mac) came here from part 4.
  3: ['1280x800', '718x937'],
  // The two game-screen sizes: parts 1 and 2 came too near the job's time limit with them. 667x375 joined them:
  // with 1280x800 and 667x375 part 3 used 741 of its 840 seconds.
  4: ['736x414', '900x600', '667x375'],
};
const part = process.env.KINGDOWN_CHECK_PART || '';
if (part && !Object.hasOwn(groups, part)) throw new Error(`Unknown KINGDOWN_CHECK_PART: ${part}`);
const sizes = Object.values(groups).flat(), seen = new Set();
assert.equal(new Set(sizes).size, sizes.length, 'each viewport belongs to one group');
const inPart = size => { seen.add(size); return !part || groups[part].includes(size); };

const base = new URL('play-scenes.html', env('PLAYABLE_URL'));
const textSize = (context, scale) => scale !== 100 && context.addInitScript(scale => new MutationObserver((_, watch) => {
  if (document.documentElement) { document.documentElement.style.fontSize = `${scale}%`; watch.disconnect(); }
}).observe(document, { childList: true }), scale);
const browser = await launch();
const faults = [], push = faults.push.bind(faults);
faults.push = (...lines) => { for (const line of lines) console.log(`!! ${line}`); return push(...lines); }; // a stopped run has told what it saw
let links, cases = 0;

// More options (the piece pool) is a ?custom=1 control: New Game has no side choice, so the default panel has no More options.
const CUSTOM_SCENES = new Set(['setup-cards', 'setup-more', 'setup-piece-pool']);
async function openScene(page, scene) {
  await page.goto(`${base.href}?scene=${scene}${CUSTOM_SCENES.has(scene) ? '&custom=1' : ''}`);
  await page.waitForFunction(scene => document.body.dataset.sceneReady === scene, scene, { timeout: 15_000 });
}

async function checkKingCapture(reducedMotion) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion, serviceWorkers: 'block' });
  const errors = trapErrors(page);
  try {
    page.setDefaultTimeout(10_000);
    await page.clock.install();
    await openScene(page, 'home-saved');
    const button = name => page.getByRole('button', { name, exact: true });
    const square = name => page.getByRole('gridcell', { name, exact: true });
    // Home reads the scene's memory save again when Continue is pressed.
    await page.evaluate(() => {
      const save = JSON.parse(localStorage.getItem('kingdown.save'));
      localStorage.setItem('kingdown.save', JSON.stringify({ ...save, back: '', fen: 'k7/6pp/8/8/8/R7/8/6MK w - - 0 1', moves: [] }));
    });
    await page.locator('.home-resume').click();
    await square('a3 White Rook').click();
    await square('a8 Black King').click();
    await square('a8 White Rook').waitFor();
    const end = page.locator('.play-turn button').filter({ has: page.getByText('End turn', { exact: true }) });
    const endActive = async () => await end.isVisible() && await end.isEnabled();
    const card = page.locator('.play-result[data-outcome="win"]');
    const skip = button('Skip result animation');
    await pauseClock(page);
    // A quick End turn waits for the moving Rook. Finish its flight before freezing the start of the win.
    if (reducedMotion === 'no-preference') await page.clock.runFor(2000);
    await end.click();
    const light = () => page.locator('.play-game[data-moment="win"] .play-board').evaluate(board => Number(getComputedStyle(board, '::after').opacity));
    if (reducedMotion === 'no-preference') {
      assert(await skip.isVisible() && !await card.isVisible(), 'The win effect starts before the result card');
      assert(!await endActive(), 'End turn is inactive during the win effect');
      await page.clock.runFor(400);
      assert(await light() > 0 && !await card.isVisible(), 'The board lights up during the win effect');
      await page.clock.runFor(1000);
    } else {
      assert(await card.isVisible() && await light() > 0, 'Reduced motion shows the win at once');
    }
    await card.getByRole('heading', { name: 'You win', exact: true }).waitFor();
    assert(!await skip.isVisible(), 'The result ends the effect');
    assert(!await endActive(), 'End turn stays inactive after the result');
    assertNoErrors(errors);
    await shot(page, `king-capture-${reducedMotion}`);
  } finally { await page.close(); }
}

/** A slow press on an empty square plays the move, and the keyboard keeps its place on the board after Undo and Send. */
async function checkBoardInput() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = trapErrors(page);
  const square = name => page.getByRole('gridcell', { name, exact: true });
  const focus = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
  try {
    page.setDefaultTimeout(10_000);
    await openScene(page, 'home-saved');
    // The first turn of the game: no reply to replay, so Undo leaves the page.
    await page.evaluate(() => localStorage.setItem('kingdown.save', JSON.stringify({ ...JSON.parse(localStorage.getItem('kingdown.save')),
      back: '', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1', moves: [] })));
    await page.locator('.home-resume').click();
    await square('e2 White Pawn').click();
    const at = await square('e4 empty').boundingBox();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
    await square('e4 White Pawn').waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0, 'A slow press on an empty square opens no Guide');
    const undo = page.locator('.play-step-back');
    await undo.focus(); await page.keyboard.press('Enter');
    await square('e4 empty').waitFor();
    assert.match(await focus(), /^[a-h][1-8] /, 'Undo with no turn to replay gives the focus to the board');

    // The scene answers the page. This wrapper holds the answer to one sent turn.
    await page.addInitScript(() => {
      let send = window.fetch;
      const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
      Object.defineProperty(window, 'fetch', { configurable: true, set(next) { send = next; }, get: () => async (input, init) => {
        const path = String(input);
        if (!/\/(?:commands|preview)$/.test(path)) return window.sentView && /\/api\/games\/[^/]+$/.test(path) ? json(window.sentView) : send(input, init);
        const view = await (await send(path.replace(/\/\w+$/, ''), { method: 'GET' })).json();
        if (path.endsWith('/preview')) return json({ revision: view.revision, legal: [] });
        await new Promise(done => { window.answerTurn = done; });
        return json(window.sentView = { ...view, revision: view.revision + 1, turn: 1, action: 'waiting', draw_offer: null, fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1 l', history: { initial_fen: view.fen, actions: ['e2-e4'] } });
      } });
    });
    await openScene(page, 'online-your-move');
    await square('e2 White Pawn').click(); await square('e4 empty').click(); await square('e4 White Pawn').waitFor();
    await undo.focus(); await page.keyboard.press('Enter');
    await square('e4 empty').waitFor();
    assert.match(await focus(), /^[a-h][1-8] /, 'Undo in an online game gives the focus to the board');
    await square('e2 White Pawn').click(); await square('e4 empty').click(); await square('e4 White Pawn').waitFor();
    const finish = page.getByRole('button', { name: /^Send/ });
    await finish.focus(); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.answerTurn);
    assert.equal(await page.locator('.play-game[data-confirming]').count(), 1, 'The turn waits for its answer');
    await page.evaluate(() => window.answerTurn());
    await page.waitForFunction(() => !document.querySelector('.play-game[data-confirming]'));
    await page.locator('.play-game[data-state="thinking"]').waitFor();
    await square('e4 White Pawn').waitFor();
    assert.match(await focus(), /^[a-h][1-8] /, 'Send gives the focus back to the board');
    assertNoErrors(errors);
  } finally { await page.close(); }
}

try {
  for (const [width, height, only] of SIZES) for (const scale of SCALES) {
    if (!inPart(`${width}x${height}`)) continue;
    const context = await browser.newContext({
      viewport: { width, height }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: width < 1000,
    });
    try {
      await context.addInitScript(function trackModals() {
        const opened = new WeakMap();
        const showModal = HTMLDialogElement.prototype.showModal;
        let order = 0;
        HTMLDialogElement.prototype.showModal = function () {
          if (!this.matches(':modal')) opened.set(this, ++order);
          return showModal.call(this);
        };
        // Top layer order follows showModal, even when the dialogs are in the reverse order in the DOM.
        window.playSceneModal = () => {
          let top = null;
          for (const dialog of document.querySelectorAll('dialog:modal')) {
            if (!top || (opened.get(dialog) ?? 0) > (opened.get(top) ?? 0)) top = dialog;
          }
          return top;
        };
        // A box cuts only what stands in it. A button that takes its place from a part outside the box (the answers to an offer, in the foot) is whole.
        window.playSceneHolds = (box, node) => {
          for (let at = node; at && at !== box;) {
            const away = /absolute|fixed/.test(getComputedStyle(at).position);
            at = away ? at.offsetParent : at.parentElement;
            if (!at || !box.contains(at)) return false;
          }
          return true;
        };
      });
      await textSize(context, scale);
      let state;
      if (!links) {
        // Cache and worker state depends only on the scene, so check it in the first context.
        const origin = await context.newPage();
        links = (await origin.goto(base.href))?.ok() ? await origin.getByRole('link').evaluateAll(list => list.map(a => new URL(a.href).searchParams.get('scene')).filter(Boolean)) : [];
        if (!links.length) throw new Error(`${base.href} has no scenes: build with KINGDOWN_TEST_PAGES=1`);
        await origin.evaluate(() => {
          const upper = document.createElement('dialog'), lower = document.createElement('dialog');
          document.body.append(upper, lower);
          lower.showModal();
          upper.showModal();
          if (window.playSceneModal() !== upper) throw new Error('The last opened dialog must be on top');
          upper.close();
          if (window.playSceneModal() !== lower) throw new Error('Closing the top dialog must uncover the lower one');
        });
        await origin.goto(new URL('/manifest.webmanifest', base).href);
        state = seed => origin.evaluate(async ({ name, seed }) => {
          if (seed) await caches.open(name);
          return JSON.stringify([await caches.keys(), (await navigator.serviceWorker.getRegistrations()).map(r => r.scope)]);
        }, { name: SENTINEL, seed });
      }
      for (const scene of links.filter(only ?? Boolean)) {
        cases++;
        const where = `${scene} ${width}x${height} ${scale}%`, found = [];
        const picture = `${scene}-${width}x${height}-${scale}`;
        let pictured = false;
        const before = await state?.(true);
        const page = await context.newPage();
        const onRequest = request => {
          const url = new URL(request.url());
          if (url.origin !== base.origin || url.pathname.startsWith('/api/')) found.push(`request to ${url.origin}${url.pathname}`);
        };
        context.on('request', onRequest);
        page.on('pageerror', error => found.push(`page error: ${error.message}`));
        try {
          await openScene(page, scene);
          found.push(...await page.evaluate(cutText), ...await page.evaluate(foldFaults, scale === 100), ...await page.evaluate(layoutFaults, ROLES), ...await page.evaluate(coveredCards), ...await page.evaluate(homeNameFaults));
          if (found.length || width === 320 && scale === 150 || scale === 100 && (width === 390 || width === 1280)) {
            await shot(page, picture);
            pictured = true;
          }
          for (const role of ROLES) for (const control of await page.getByRole(role).all()) {
            if (!await control.isVisible() || await control.isDisabled() || await control.evaluate(outsideLayer)) continue;
            if (await control.evaluate(restingCard) || await control.evaluate(underPile) || await control.evaluate(underSign) || await control.evaluate(inThePast)) continue;
            const label = `${role} "${(await control.getAttribute('aria-label') ?? await control.innerText()).trim().slice(0, 40)}"`;
            // The piece pool draws the tap target on the label around its screen-reader-only input.
            const poolInput = role === 'checkbox' && await control.evaluate(node => node.matches('.pool-row > input.kd-sr'));
            const target = poolInput ? control.locator('..') : control;
            const cut = await target.evaluate(cutBy);
            if (cut) found.push(`${label} is cut by ${cut}`);
            try { await target.click({ trial: true, timeout: 1500 }); }
            catch (error) { found.push(`${label} takes no tap: ${/intercepts pointer events/.test(error.message) ? `${error.message.match(/<\w+[^>]*>/g)?.at(-1) ?? 'an element'} covers it` : error.message.split('\n')[0]}`); }
          }
          // A folded hand: one press on the pile opens it and does nothing else. Then each card passes the rules of an open hand.
          const pile = page.locator('.play-game[data-folded] .play-hand:visible');
          if (await pile.count() && !await pile.evaluate(outsideLayer)) {
            found.push(...await page.evaluate(pileFaults));
            const chosen = () => page.evaluate(() => JSON.stringify([document.querySelector('.play-game').dataset.armed ?? '', document.querySelectorAll('.play-card[aria-pressed="true"]').length, document.querySelector('.play-reader').innerText]));
            const said = await chosen();
            await pile.click({ timeout: 1500 }).catch(error => found.push(`the pile of cards takes no tap: ${error.message.split('\n')[0]}`));
            if (!await page.waitForFunction(() => !document.querySelector('.play-game[data-folded]'), null, { timeout: 1500 }).then(() => true, () => false)) found.push('a press on the pile does not open the hand');
            else {
              await page.evaluate(() => Promise.allSettled(document.querySelector('.play-hand').getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)));
              if (await chosen() !== said) found.push('the press that opens the pile does more than open it');
              for (const card of await page.locator('.play-hand .play-card:visible').all()) {
                if (await card.isDisabled() || await card.evaluate(outsideLayer)) continue;
                await card.click({ trial: true, timeout: 1500 }).catch(error => found.push(`card "${error.message.split('\n')[0]}" of the open hand takes no tap`));
              }
              found.push(...await page.evaluate(cutText), ...await page.evaluate(layoutFaults, ROLES), ...await page.evaluate(coveredCards));
              await shot(page, `${picture}-open`);
            }
          }
          // In the past nothing on the table acts: a press on your power only comes back to the match.
          const past = page.locator('.play-game[data-looking] .play-own .play-power:visible');
          if (await past.count()) {
            const box = await past.boundingBox();
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            const now = await page.waitForFunction(() => !document.querySelector('.play-game[data-looking]'), null, { timeout: 1500 }).then(() => page.evaluate(() => document.querySelector('.play-game').dataset.armed || ''), () => 'the past');
            if (now) found.push(`a press on your power in the past does not only come back to the match: ${now}`);
          }
          // Last: it writes other names in the page.
          found.push(...await page.evaluate(handFaults), ...await page.evaluate(cutText), ...await page.evaluate(coveredCards));
        } catch (error) { found.push(error.message.split('\n')[0]); }
        const after = await state?.(false);
        if (state && (after !== before || !after.includes(SENTINEL))) found.push(`the origin's caches and service workers change: ${before} before, ${after} after`);
        if (found.length && !pictured) await shot(page, picture).catch(() => {});
        await page.close();
        context.off('request', onRequest);
        const lines = [...new Set(found)];
        if (lines.length) faults.push(`${where}:\n    ${lines.join('\n    ')}`);
      }
    } finally { await context.close(); }
  }
  // The result sheet at eight sizes and three text sizes: the outcome, the cause and every button stay on the screen and cover no square,
  // and a rematch offer keeps the height of the card.
  const sheets = ['solo-win', 'online-loss', 'online-loss-offer'];
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [568, 320], [844, 390], [1024, 768], [1280, 800], [1440, 900]]) for (const scale of [100, 150, 200]) {
    if (!inPart(`${width}x${height}`)) continue;
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: width < 1000 });
    await textSize(context, scale);
    const heights = {};
    for (const scene of sheets) {
      cases++;
      const page = await context.newPage(), where = `${scene} ${width}x${height} ${scale}%`;
      try {
        await openScene(page, scene);
        const sheet = await page.evaluate(() => {
          // The 64 squares as they are drawn: the grid is a flat box and higher than the board that leans back.
          const cells = [...document.querySelectorAll('.play-grid .play-square')].map(cell => cell.getBoundingClientRect());
          const board = { left: Math.min(...cells.map(c => c.left)), top: Math.min(...cells.map(c => c.top)), right: Math.max(...cells.map(c => c.right)), bottom: Math.max(...cells.map(c => c.bottom)) }, out = [], full = document.documentElement.style.fontSize === '';
          for (const node of document.querySelectorAll('.play-result-body h3, .play-result-cause, .play-result-actions button')) {
            const box = node.getBoundingClientRect(), name = `"${node.textContent.trim().slice(0, 20)}"`;
            if (!node.checkVisibility({ visibilityProperty: true })) out.push(`${name} is hidden`);
            else if (box.top < -1 || box.bottom > innerHeight + 1 || box.left < -1 || box.right > innerWidth + 1) out.push(`${name} leaves the screen`);
            // The board keeps its colours and every square stays in sight. A larger text size may lay its paper over the board.
            else if (full && box.top < board.bottom - 1 && box.bottom > board.top + 1 && box.left < board.right - 1 && box.right > board.left + 1) out.push(`${name} covers a square`);
          }
          return { out, height: Math.round(document.querySelector('.play-result').getBoundingClientRect().height) };
        });
        heights[scene] = sheet.height;
        faults.push(...sheet.out.map(line => `${where}: ${line}`));
      } catch (error) { faults.push(`${where}: ${error.message.split('\n')[0]}`); }
      await page.close();
    }
    if (heights['online-loss'] !== heights['online-loss-offer']) faults.push(`online-loss-offer ${width}x${height} ${scale}%: a rematch offer changes the card height from ${heights['online-loss']} to ${heights['online-loss-offer']} px`);
    await context.close();
  }
  if (!part || part === '2') {
    cases++;
    try { await checkBoardInput(); console.log('ok board input: a slow press plays, and the keyboard keeps its place after Undo and Send'); }
    catch (error) { faults.push(`board input: ${error.message}`); }
  }
  for (const motion of part && part !== '2' ? [] : ['no-preference', 'reduce']) {
    cases++;
    const label = motion === 'reduce' ? 'reduced motion' : 'normal motion';
    try {
      await checkKingCapture(motion);
      console.log(`ok king capture with ${label}: the win shows and End turn is inactive`);
    } catch (error) { faults.push(`king capture with ${label}: ${error.message}`); }
  }
} finally { await browser.close(); }
assert.deepEqual(seen, new Set(sizes), 'every viewport must run in CI');
if (faults.length) { console.error(`play scenes: ${faults.length} case(s) fail\n  ${faults.join('\n  ')}`); process.exit(1); }
console.log(`play scenes${part && ` part ${part}`}: all ${cases} cases pass (${links.length} scenes)`);

/** Check the visible title and the full accessible names in the list of games. */
async function homeNameFaults() {
  const out = [], range = document.createRange();
  if (document.body.dataset.sceneReady?.startsWith('home-')) {
    const logos = document.querySelectorAll('.play-home h1 img');
    if (logos.length !== 1 || logos[0].alt !== 'King Down') out.push('Home needs one title image named King Down');
    else {
      const image = logos[0];
      await image.decode();
      // Pixel draws its own title with `content`: the shape comes from that picture.
      const drawn = getComputedStyle(image).content.match(/^url\("(.+)"\)$/)?.[1], art = drawn ? Object.assign(new Image(), { src: drawn }) : image;
      await art.decode();
      // A picture from the style sheet has no size until the page has it too, and no event says when.
      for (const end = performance.now() + 5000; !image.getBoundingClientRect().height && performance.now() < end;) await new Promise(requestAnimationFrame);
      const box = image.getBoundingClientRect();
      if (!image.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || !box.width || !box.height ||
          box.top < -1 || box.left < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) {
        out.push('The King Down title is hidden or cut on Home');
      }
      if (Math.abs(box.width - box.height * art.naturalWidth / art.naturalHeight) > 1) out.push('The King Down title is distorted');
    }
  }
  for (const name of document.querySelectorAll('.home-game-row > strong')) {
    if (!name.checkVisibility({ visibilityProperty: true })) continue;
    range.selectNodeContents(name);
    const lines = new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top / 4))).size;
    if (lines > 1) out.push(`name "${name.textContent}" takes ${lines} lines in a Home game row`);
    if (name.title !== name.textContent) out.push(`name "${name.textContent}" has no title with the full name in a Home game row`);
    // The row shows the name; a status that repeats it breaks a long handle in a narrow row.
    const status = name.nextElementSibling;
    if (status?.matches('span') && name.textContent && status.textContent.includes(name.textContent)) out.push(`status "${status.textContent}" repeats the name in a Home game row`);
  }
  // Ticket 17, points 5 and 6: a status of parts ("A · B") breaks only after a "·". A part breaks only when it alone is wider than its line.
  for (const line of document.querySelectorAll('.home-game-row > span:not(.profile-portrait), .home-state strong, .home-game-copy > span, .play-game[data-online] .opponent-clock')) {
    if (!line.checkVisibility({ visibilityProperty: true }) || !line.textContent.includes(' · ')) continue;
    const chars = [], walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) for (let i = 0; i < walk.currentNode.length; i++) {
      range.setStart(walk.currentNode, i); range.setEnd(walk.currentNode, i + 1);
      const rect = [...range.getClientRects()].find(r => r.width > 0);
      chars.push({ char: walk.currentNode.data[i], row: rect && !/\s/.test(walk.currentNode.data[i]) ? Math.round(rect.top / 4) : null });
    }
    const text = chars.map(c => c.char).join(''), rowOf = (from, step) => { for (let i = from; i >= 0 && i < chars.length; i += step) if (chars[i].row != null) return chars[i].row; return null; };
    for (let i = text.indexOf('·'); i >= 0; i = text.indexOf('·', i + 1)) if (rowOf(i - 1, -1) !== chars[i].row) out.push(`status "${text}" starts a line with "·"`);
    const font = getComputedStyle(line), probe = document.createElement('span');
    Object.assign(probe.style, { position: 'absolute', whiteSpace: 'nowrap', font: font.font, letterSpacing: font.letterSpacing, visibility: 'hidden' });
    let start = 0;
    const parts = text.split(' · ');
    for (const [i, part] of parts.entries()) {
      const rows = new Set(chars.slice(start, start + part.length).map(c => c.row).filter(row => row != null));
      // The "·" stays with its part, so the part with its "·" must fit.
      probe.textContent = i < parts.length - 1 ? part + ' ·' : part; document.body.append(probe);
      const wide = probe.getBoundingClientRect().width > line.clientWidth + 1; probe.remove();
      if (rows.size > 1 && !wide) out.push(`status "${text}" breaks inside "${part}", which fits on one line`);
      start += part.length + 3;
    }
  }
  return out;
}

/** In the page: a control must be active in this layer and visible without keyboard focus. */
function outsideLayer(node) { const modal = window.playSceneModal(); return !!node.closest('[inert], .shell-skip:not(:focus-visible)') || !!modal && !modal.contains(node); }

/** In the page: a card of your hand while the other player's time is up. The game ends now, so the note of the claim can lie over it on a small screen. */
function restingCard(node) { return node.matches('.play-hand .play-card') && !!node.closest('.play-game').querySelector('.online-actions[data-claim]'); }

/** In the page: a card of a folded hand under the top one. The pile is one place for a press (pileFaults), and opens to the whole hand. */
function underPile(node) { return !!node.closest('.play-game[data-folded] .play-hand') && !node.matches('[data-top]'); }

/** In the page: your power and your cards while the board shows the past. A press there comes back to the match (outsidePanel in main.ts). */
function inThePast(node) { return !!node.closest('.play-game[data-looking] .play-own :is(.play-power, .play-hand)'); }

/** In the page: the button of your moves under words with a film sign. There the whole paper is that sign (oak/scroll.css), so the sign must take the press. */
function underSign(node) {
  if (!node.matches('.scroll-toggle')) return false;
  const box = node.getBoundingClientRect();
  return !!document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('.play-clip');
}

/** In the page: the box that clips part of this control, if any (a scroll box can show all of it). */
function cutBy(control) {
  let box = control.getBoundingClientRect();
  for (let node = control.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node), edge = node.getBoundingClientRect();
    if (/auto|scroll/.test(style.overflowX + style.overflowY)) { box = edge; continue; }
    if (/hidden|clip/.test(style.overflowX + style.overflowY) && (box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1)) return `${node.tagName.toLowerCase()}.${[...node.classList].join('.')}`;
  }
  return '';
}

/** In the page: horizontal viewport overflow and overlaps between visible text and controls. */
function layoutFaults(roles) {
  const out = [], range = document.createRange(), modal = window.playSceneModal(), root = modal ?? document.body;
  const width = document.documentElement.clientWidth;
  const regions = [
    'header, footer, nav, [role="toolbar"]',
    '.home-secondary-actions, .home-start, .home-card, .home-seat, .home-choice',
    '.play-opp, .play-own, .play-turn, .play-hand, .play-reader, .play-result',
    '.guide-entry-pane, .turn-steps',
  ].join(', ');
  const hidden = '[inert], .kd-sr, .shell-skip:not(:focus-visible), script, style';
  // A clip of 50% from each side leaves nothing on the screen: the words stay for a screen reader.
  const clipped = node => { for (; node && node !== root; node = node.parentElement) if (getComputedStyle(node).clipPath === 'inset(50%)') return true; return false; };
  const shown = node => (!modal || modal.contains(node)) && !node.closest(hidden) && !clipped(node) &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const short = label => label.trim().split('\n', 1)[0].slice(0, 40).trimEnd();
  const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const scrolls = value => value === 'auto' || value === 'scroll';
  for (const node of [root, ...root.querySelectorAll('*')]) {
    if (node.clientWidth && node.scrollWidth > node.clientWidth + 1 && shown(node) && scrolls(getComputedStyle(node).overflowY)) {
      const name = [node.localName, ...node.classList].join('.');
      out.push(`${name} has horizontal overflow (${node.scrollWidth} px of content in ${node.clientWidth} px)`);
    }
  }
  // Two items in the same scroll box can scroll into view together.
  const visibleBox = (box, node, scrollWith, inner = node) => {
    let { left, right, top, bottom } = box;
    for (; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX === 'visible' && style.overflowY === 'visible' || !window.playSceneHolds(node, inner)) continue;
      const edge = node.getBoundingClientRect();
      const shared = scrollWith && node.contains(scrollWith);
      if (style.overflowX !== 'visible' && !(shared && scrolls(style.overflowX))) { left = Math.max(left, edge.left); right = Math.min(right, edge.right); }
      if (style.overflowY !== 'visible' && !(shared && scrolls(style.overflowY))) { top = Math.max(top, edge.top); bottom = Math.min(bottom, edge.bottom); }
    }
    return right - left > 1 && bottom - top > 1 ? { left, right, top, bottom } : null;
  };
  const clip = (boxes, edge, scrollWith, inner) => boxes.map(box => visibleBox(box, edge, scrollWith, inner)).filter(Boolean);
  const groups = new Map(), switches = [];
  const add = (host, label, boxes, node = host) => {
    const edge = node === host ? host.parentElement : host;
    const visible = clip(boxes, edge, null, host);
    if (visible.some(box => box.left < -1)) out.push(`${label} crosses the left viewport edge`);
    if (visible.some(box => box.top < -1)) out.push(`${label} crosses the top viewport edge`);
    if (visible.some(box => box.right > width + 1)) out.push(`${label} crosses the right viewport edge`);
    if (!boxes.length || host.closest('.kd-switch-indicator')) return;
    const card = host.closest('.play-game[data-hand="hand"] .play-hand .play-card');
    for (let group = modal ?? host.closest(regions); group; group = modal ? null : group.parentElement?.closest(regions)) {
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push({ node, label, boxes, edge, card, host });
    }
  };
  const selector = ['button', 'a[href]', 'input:not([type="hidden"])', 'label.pool-row', 'select', 'textarea', ...roles.map(role => `[role="${role}"]`)].join(', ');
  for (const control of document.querySelectorAll(selector)) {
    if (!shown(control)) continue;
    const label = short(control.getAttribute('aria-label') ??
      document.getElementById(control.getAttribute('aria-labelledby'))?.textContent ??
      control.innerText ?? '');
    const mark = control.querySelector('.kd-switch-indicator');
    // Continue on Home is a button without a drawn edge around its whole card, and New match stands on the free part of that card.
    // Its drawn parts (the small board and the gold bar) and its words keep clear of New match, and each point of New match is New match.
    const drawn = control.matches('.home-waits .home-resume-wide') ? [...control.querySelectorAll('.mini-board, .home-resume-cta')].filter(shown) : [];
    add(control, `control "${label}"`, (drawn.length ? drawn : [control]).map(node => node.getBoundingClientRect()));
    if (control.matches('.home-waits .home-side-new')) {
      const { left, top, width, height } = control.getBoundingClientRect();
      for (const x of [2, width / 4, width / 2, width * 3 / 4, width - 2]) for (const y of [2, height / 2, height - 2]) {
        const hit = document.elementFromPoint(left + x, top + y);
        if (hit && !control.contains(hit)) out.push(`control "${label}" takes no tap at ${Math.round(x)}, ${Math.round(y)} of its box`);
      }
    }
    if (mark) {
      const tile = control.parentElement;
      const track = visibleBox(mark.getBoundingClientRect(), mark.parentElement, tile);
      if (track) switches.push({ tile, mark, track, label });
    }
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let leaf; (leaf = walk.nextNode());) {
    const host = leaf.parentElement, words = leaf.textContent.trim();
    if (!words || !shown(host)) continue;
    range.selectNodeContents(leaf);
    const boxes = [...range.getClientRects()].map(rect => ({
      left: rect.left, right: rect.right, top: rect.top + rect.height / 4, bottom: rect.bottom - rect.height / 4,
    }));
    const label = `text "${short(words)}"`;
    add(host, label, boxes, leaf);
    for (const { tile, mark, track, label: name } of switches) {
      if (tile.contains(host) && !mark.contains(host) && clip(boxes, host, tile).some(box => overlaps(box, track))) {
        out.push(`${label} goes over switch "${name}"`);
      }
    }
  }
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      if (a.node.contains(b.node) || b.node.contains(a.node)) continue;
      // A king's name sits in the clear top of the tap area of his power and of his cards: it must stay apart from the power's name and from the drawn cards.
      const power = [a, b].find(item => item.node.matches?.('.play-opp :is(.play-power, .play-rival-cards)'));
      const king = power && (power === a ? b : a);
      if (king?.node.nodeType === Node.TEXT_NODE && king.node.parentElement.closest('.play-opponent-name')) {
        const top = Math.min(...[...power.node.querySelectorAll(power.node.matches('.play-power') ? '[data-button-label]' : '.play-rival-mark')].map(node => node.getBoundingClientRect().top));
        if (king.boxes.every(box => box.bottom <= top)) continue;
      }
      // The painted cards fan out: their button boxes can overlap. Their labels and tap targets still have checks.
      if (a.card && b.card && a.card !== b.card && (a.node === a.card || b.node === b.card)) continue;
      if (!a.boxes.some(box => b.boxes.some(other => overlaps(box, other)))) continue;
      const aBoxes = clip(a.boxes, a.edge, b.node, a.host);
      const bBoxes = clip(b.boxes, b.edge, a.node, b.host);
      if (aBoxes.some(box => bBoxes.some(other => overlaps(box, other)))) out.push(`${a.label} overlaps ${b.label}`);
    }
  }
  return out;
}

/** In the page: the pile of a folded hand stays on the screen, and each point of the 44 px in its middle is the pile. */
function pileFaults() {
  const hand = document.querySelector('.play-game[data-folded] .play-hand'), out = [];
  const drawn = [...hand.querySelectorAll('.play-card')].map(card => card.getBoundingClientRect()).filter(box => box.width);
  if (!drawn.length) return ['the pile of cards is empty'];
  const pile = { left: Math.min(...drawn.map(b => b.left)), right: Math.max(...drawn.map(b => b.right)), top: Math.min(...drawn.map(b => b.top)), bottom: Math.max(...drawn.map(b => b.bottom)) };
  if (pile.left < -.5 || pile.top < -.5 || pile.right > innerWidth + .5 || pile.bottom > innerHeight + .5) out.push('the pile of cards passes the screen edge');
  const x = (pile.left + pile.right) / 2, y = (pile.top + pile.bottom) / 2;
  for (const dx of [-21.5, 0, 21.5]) for (const dy of [-21.5, 0, 21.5]) if (!hand.contains(document.elementFromPoint(x + dx, y + dy))) out.push(`the pile of cards takes no tap ${dx} px, ${dy} px from its middle`);
  if (hand.querySelectorAll('.play-card[data-top]').length !== 1) out.push('the pile of cards has no top card');
  if (hand.getAttribute('aria-expanded') !== 'false') out.push('the pile of cards does not say that it is folded');
  return out;
}

/** In the page: with each power name, each card in your hand stays on the screen and takes a tap on 44 px. A hand that is locked (inert) after your move takes none. */
function handFaults() {
  const own = document.querySelector('.play-own'), out = [];
  if (!own?.checkVisibility({ visibilityProperty: true })) return out;
  const label = own.querySelector('.play-power [data-button-label]');
  for (const name of label ? ['Freeze', 'Ice Wall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap', 'Holy Light', 'Mercy', 'Death Touch', 'Darkness'] : ['']) {
    if (label) label.textContent = name;
    const at = name && ` with ${name}`;
    if (own.closest('[inert]') || window.playSceneModal()) continue;
    // The open list of the moves takes the place of your cards on a small screen (oak/bottom.css).
    const list = !!own.closest('.play-game[data-scroll-open]');
    for (const card of own.querySelectorAll('.play-card')) {
      const edge = card.getBoundingClientRect();
      if (!edge.width || list && !card.checkVisibility({ visibilityProperty: true })) continue;
      const called = `card "${card.querySelector('[data-button-label]')?.textContent.trim()}"`;
      if (edge.left < -.5 || edge.right > innerWidth + .5) out.push(`${called} passes the screen edge${at}`);
      // The hit test can start up to 1 px outside the box.
      let tap = 0;
      for (let x = edge.left - 1; x < edge.right + 1; x += .5) if (document.elementFromPoint(x, edge.top + edge.height / 2)?.closest('.play-card') === card) tap += .5;
      if (tap < 44 && !card.closest('[inert]') && !card.closest('.play-game')?.querySelector('.online-actions[data-claim]')) out.push(`${called} takes a tap on ${tap} px${at}`);
    }
  }
  return out;
}

/** In the page: a card name in the hand that another card covers. The fanned card boxes can overlap; their names cannot. */
function coveredCards() {
  const out = [], range = document.createRange(), name = card => card.querySelector('[data-button-label]')?.textContent.trim();
  for (const card of document.querySelectorAll('.play-hand .play-card')) {
    if (card.matches('.play-game[data-folded] .play-hand .play-card:not([data-top])')) continue; // only the top card of a pile shows its name
    const walk = document.createTreeWalker(card.querySelector('[data-button-label]') ?? card, NodeFilter.SHOW_TEXT);
    letters: for (let text; (text = walk.nextNode());) for (let i = 0; i < text.length; i++) {
      if (!text.data[i].trim()) continue;
      range.setStart(text, i); range.setEnd(text, i + 1);
      const box = range.getBoundingClientRect(), y = box.top + box.height / 2;
      for (const x of [box.left + box.width / 4, box.left + box.width / 2, box.right - box.width / 4]) {
        const other = document.elementFromPoint(x, y)?.closest('.play-card');
        if (other && other !== card) { out.push(`card name "${name(card)}" is covered by card "${name(other)}"`); break letters; }
      }
    }
  }
  return out;
}

/**
 * In the page: text and controls of the reader that a scroll box hides before a scroll. A control and a line of text
 * never show in part. At 100% text (`full`) each line shows; at a larger text size a line can wait below the fold.
 */
function foldFaults(full) {
  const out = [], range = document.createRange(), items = [];
  const name = node => [node.localName, ...node.classList].join('.');
  const areas = ['.play-reader', '.play-result', '.home-choice', ...(innerWidth > innerHeight && innerWidth < 1000 ? ['dialog.new-game-panel[open] .setup-controls'] : [])].join(', ');
  for (const reader of document.querySelectorAll(areas)) {
    if (reader.closest('[inert]') || !reader.checkVisibility({ visibilityProperty: true })) continue;
    for (const control of reader.querySelectorAll('button, a[href]')) {
      if (!control.checkVisibility({ visibilityProperty: true })) continue;
      const label = `control "${control.innerText.trim().split('\n', 1)[0]}"`, edge = control.getBoundingClientRect();
      items.push({ node: control, label, boxes: [edge] });
      // A label that wraps in a short control runs out of its box.
      const words = document.createTreeWalker(control, NodeFilter.SHOW_TEXT), lines = [];
      for (let text; (text = words.nextNode());) {
        if (!text.textContent.trim() || text.parentElement.closest('.kd-sr, [aria-hidden="true"]') || !text.parentElement.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        if (text.parentElement.getBoundingClientRect().width <= 2) continue; // a label for screen readers only
        range.selectNodeContents(text); lines.push(...range.getClientRects());
      }
      if (lines.some(r => r.height >= 2 && (r.top + r.height / 4 < edge.top - 1 || r.bottom - r.height / 4 > edge.bottom + 1))) out.push(`${label} has a label that runs out of its box`);
    }
    const walk = document.createTreeWalker(reader, NodeFilter.SHOW_TEXT);
    for (let text; (text = walk.nextNode());) {
      const host = text.parentElement, words = text.textContent.trim();
      if (!words || host.closest('button, a[href], .kd-sr, [aria-hidden="true"]') || !host.checkVisibility({ visibilityProperty: true })) continue;
      range.selectNodeContents(text);
      // Each line, less a quarter of its height at the top and the bottom, as in cutText.
      const boxes = [...range.getClientRects()].filter(r => r.width >= 2 && r.height >= 2).map(r => ({ top: r.top + r.height / 4, bottom: r.bottom - r.height / 4 }));
      items.push({ node: host, label: `text "${words.slice(0, 40)}"`, boxes, text: true });
    }
  }
  for (const { node, label, boxes, text } of items) {
    for (let box = node.parentElement; box && !box.matches('.play-game'); box = box.matches('dialog') ? null : box.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(box).overflowY) || !window.playSceneHolds(box, node)) continue;
      const edge = box.getBoundingClientRect(), top = edge.top + box.clientTop, bottom = top + box.clientHeight;
      const outside = boxes.filter(b => b.top < top - 1 || b.bottom > bottom + 1);
      if (!outside.length) continue;
      const cut = !text || outside.some(b => b.bottom > top + 1 && b.top < bottom - 1);
      if (cut) out.push(`${label} is cut by the scroll box ${name(box)} at rest`);
      else if (full) out.push(`${label} is below the fold of ${name(box)}`);
      break;
    }
  }
  return out;
}
