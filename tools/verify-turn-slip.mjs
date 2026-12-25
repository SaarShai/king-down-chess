import assert from 'node:assert/strict';
import { assertNoErrors, env, launch, trapErrors } from './lib/checks.mjs';

// Restore the same opening deal through Setup so Burn is unavailable and Freeze and Flight can both be inspected.
const cards = ['Strike', 'Flight', 'Burn', 'Freeze'];
const deal = { back: 'MRRKAGNO', player: 0, rules: {
  kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Mud', power: 'March' }], hands: [cards, cards],
} };
const sizes = [[320, 568], [390, 844], [768, 1024], [1440, 900]];
const browser = await launch();
try {
  for (const [width, height] of sizes) {
    const touch = width <= 768;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'no-preference', serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = trapErrors(page);
    await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
    await page.evaluate(deal => sessionStorage.setItem('kingdown.new-game-return', JSON.stringify({
      setup: 'both', level: 'casual', sideChoice: 'light', opponent: 'computer', options: { speed: 'fast' }, deal,
    })), deal);
    await page.getByRole('button', { name: /^New game/ }).click();
    await page.getByRole('button', { name: 'Start game', exact: true }).click();
    const screen = page.locator('.play-game'), buttons = screen.locator('.play-turn-buttons');
    const slip = screen.locator('.play-turn-slip');
    const square = name => screen.getByRole('gridcell', { name: new RegExp('^' + name + ' ') });
    const ready = () => page.waitForFunction(() => {
      const board = globalThis.__kdPaperBoard;
      // The Home art and then the Versus card cover the screen for about 1.8 s; the board can be ready before they leave.
      return board && !board.intro.running() && !board.busy() && document.querySelector('.play-game')?.dataset.state === 'ready'
        && !document.querySelector('.play-versus, .home-reveal-still');
    }, null, { timeout: 60000 });
    await ready();
    await page.evaluate(() => document.fonts.ready);
    const readings = [];
    async function measure(state) {
    // The tray slides the hand and the buttons (about 0.4 s): measure where they come to rest.
    if (await screen.getAttribute('data-tray')) await page.waitForTimeout(700);
      const sample = await screen.evaluate(game => {
        const box = selector => game.querySelector(selector).getBoundingClientRect();
        // A waiting End turn stands pressed into the wood (oak/menus.css, --press). Its place is the box without that travel.
        const place = selector => box(selector).y - (parseFloat(getComputedStyle(game.querySelector(selector)).translate.split(' ')[1]) || 0);
        const footer = box('.play-turn');
        const guide = box('.play-own .play-book');
        const armed = !!game.querySelector('.play-turn-slip:not([hidden]) .play-cancel-armed');
        // On the table the slip is an empty sheet over the whole screen that takes no press: only Cancel stands on it, and the reader has the words.
        const slip = !game.dataset.tray ? box('.play-turn-slip') : armed ? box('.play-cancel-armed') : new DOMRect();
        const endButton = armed ? '.play-cancel-armed' : '.play-turn-buttons > button:last-child', end = box(endButton);
        // A control that the tray has put away (hidden or faded out) is not a target.
        const actions = [...game.querySelectorAll('.play-turn-buttons > button, .play-cancel-armed')]
          .filter(button => { const css = getComputedStyle(button); return css.visibility !== 'hidden' && +css.opacity > 0; })
          // The tray slides End turn up into place: measure where it comes to rest, as for `place` above.
          .map(button => { const r = button.getBoundingClientRect(), dy = parseFloat(getComputedStyle(button).translate.split(' ')[1]) || 0;
            return new DOMRect(r.x, r.y - dy, r.width, r.height); }).filter(r => r.width && r.height);
        const cards = [...game.querySelectorAll('.play-hand .play-card')];
        const boxes = cards.flatMap(card => [card, card.querySelector('[data-button-label]')].map(node => node.getBoundingClientRect()));
        const hits = cards.map(card => {
          // Under an opened card the hand shrinks to a strip of paintings without titles; then the painting is the target.
          const label = card.querySelector('[data-button-label]').getBoundingClientRect();
          const r = label.width && label.height ? label : card.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        });
        const hitTitles = cards.filter((card, i) => card.contains(hits[i])).length;
        const covers = [...new Set(hits.filter((hit, i) => !cards[i].contains(hit)).map(hit => hit ? hit.tagName + '.' + hit.className : 'none'))];
        const overlap = r => Math.max(0, Math.min(r.right, slip.right) - Math.max(r.left, slip.left)) *
          Math.max(0, Math.min(r.bottom, slip.bottom) - Math.max(r.top, slip.top));
        return { tray: game.dataset.tray ?? '', guide: place('.play-own .play-book'), end: place(endButton), armed, page: !!game.querySelector('.spell-page'), turnPage: !!game.querySelector('.turn-page'), guideOverlap: overlap(guide),
          actions: actions.length, actionWidth: Math.min(guide.width, end.width, ...actions.map(r => r.width)),
          actionHeight: Math.min(guide.height, end.height, ...actions.map(r => r.height)),
          actionBottom: Math.max(...actions.map(r => r.bottom)), board: box('.play-board').width,
          // The painted valley runs past the screen edges and is clipped there: ask whether the screen can pan, and whether a control leaves it.
          overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth, (game.scrollLeft = 1e4, game.scrollLeft),
            ...[...game.querySelectorAll('button, .play-board, .play-card, .play-turn-slip, .play-reader')].map(node => node.getBoundingClientRect())
              .filter(r => r.width && r.height).map(r => Math.round(Math.max(-r.left, r.right - innerWidth)))),
          cards: cards.length, hitTitles, covers, reserved: guide.top - footer.top, slipHeight: slip.height,
          slipGap: slip.height ? guide.top - slip.bottom : null,
          // On phones the hand-cards grow into the idle slip row, down to the buttons (the Oak Gate look, approved 2026-12-23).
          cardGap: (slip.height ? slip.top : guide.top) - Math.max(...boxes.map(r => r.bottom)),
          overlap: Math.max(...boxes.map(overlap)), readerGap: box('.play-own').top - box('.play-reader').bottom };
      });
      readings.push({ state, ...sample });
      console.log(width, state, JSON.stringify(sample));
      const at = width + 'px ' + state;
      assert.equal(sample.cards, 4, at);
      assert.equal(sample.overlap, 0, at + ' slip/card or title intersection in square pixels');
      // When no step is left, the turn page lies over the locked hand (turn-page.ts); every other state keeps each card tappable.
      // A move that waits for End turn puts the hand of the tray to rest (oak/tray.css, data-tray=seal): it takes no press until Undo.
      assert.equal(sample.hitTitles, sample.turnPage || sample.tray === 'seal' ? 0 : 4, at + ' tappable card titles (covered by ' + sample.covers.join(', ') + ')');
      assert.equal(sample.overflow, 0, at + ' horizontal overflow');
      // The tray (oak/tray.css) has no slip row: the hand, or End turn, fills it, and Cancel stands in the place of Undo.
      if (!sample.tray) {
        assert.equal(sample.reserved, 46, at + ' permanent 44px slip row and 2px gap');
        assert.ok(sample.cardGap >= 2, at + ' clearance above the slip row');
      }
      const target = sample.tray ? 44 : 48; // the Guide disc of the tray is 44 px round
      assert.ok(sample.actionWidth >= target && sample.actionHeight >= target && sample.actionBottom <= height, at + ' action targets');
      // The tray gives the rival's cards and the scroll of the match their own rows: at 320 x 568 the board keeps 286 px.
      if (width === 320) assert.equal(sample.board, sample.tray ? 286 : 304, at + ' board width');
      // A card that cannot be used now opens as a page with Close in the place of End turn.
      assert.equal(sample.armed, state === 'Freeze' || state === 'Flight' || (state === 'Burn' && sample.page), at + ' Cancel or Close replaces End turn for a card');
      assert.equal(sample.guideOverlap, 0, at + ' Guide remains clear');
      if (sample.tray) {
        // nothing more: the tray has no slip row to measure
      } else if (sample.armed) {
        assert.equal(sample.actions, 2, at + ' Guide and Cancel share the action row');
        assert.equal(sample.slipHeight, sample.actionHeight, at + ' armed card fills the action row');
        assert.equal(sample.slipGap, -sample.actionHeight, at + ' Cancel is level with Guide');
      } else if (sample.slipHeight) {
        assert.equal(sample.slipHeight, 44, at + ' slip height');
        assert.equal(sample.slipGap, 2, at + ' clearance below the slip');
      }
    }
    await slip.waitFor({ state: 'hidden' });
    await measure('idle');
    // The tray places the reader itself (oak/tray.css): the rail gap applies only without it.
    if (width === 1440 && !readings[0].tray) assert.equal(readings[0].readerGap, 12, 'no opening History allowance in the wide rail');
    const hand = screen.locator('.play-hand');
    await hand.getByRole('button', { name: 'Burn', exact: true }).click();
    await slip.filter({ hasText: 'No enemy stands on d4, e4, d5 or e5.' }).waitFor();
    await measure('Burn');
    await square('e2').click();
    await screen.locator('.play-square[aria-selected="true"][aria-label^="e2 "]').waitFor();
    await measure('piece selected');
    await square('e4').click();
    await screen.locator('.play-reader').filter({ hasText: /e2.*e4|to e4/ }).waitFor({ state: 'attached' }); // End turn stands in its place on the table
    await slip.waitFor({ state: 'hidden' });
    assert.equal(await screen.getAttribute('data-state'), 'draft');
    assert.ok(await buttons.getByRole('button', { name: 'End turn', exact: true }).isEnabled());
    await measure('e2–e4');
    await buttons.getByRole('button', { name: 'Undo', exact: true }).click();
    await ready();
    await slip.waitFor({ state: 'hidden' });
    await measure('undo');
    for (const [card, cost] of [['Freeze', 'You can still move'], ['Flight', 'Uses your move']]) {
      await hand.getByRole('button', { name: card, exact: true }).click();
      await slip.filter({ hasText: cost }).waitFor();
      await measure(card);
      await slip.getByRole('button', { name: /Cancel/ }).click();
    }
    await square('e2').click();
    await square('e4').click();
    await buttons.getByRole('button', { name: 'End turn', exact: true }).click();
    if (!await screen.getAttribute('data-tray')) await buttons.getByRole('button', { name: 'Replay', exact: true }).waitFor();
    await screen.locator('.match-scroll .scroll-move').nth(1).waitFor({ state: 'attached' });
    await ready();
    await measure('first reply');
    for (const control of readings[0].tray ? ['guide'] : ['guide', 'end']) {
      const positions = readings.map(row => row[control]);
      assert.ok(Math.max(...positions) - Math.min(...positions) <= 1, width + 'px ' + control + ' vertical travel');
    }
    assertNoErrors(errors);
    await context.close();
  }
} finally {
  await browser.close();
}
