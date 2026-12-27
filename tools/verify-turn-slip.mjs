import assert from 'node:assert/strict';
import { assertNoErrors, env, launch, trapErrors } from './lib/checks.mjs';
import { DOUBLE_TAP, openCustomSetup, panel } from './lib/screen-names.mjs';

// Restore the same opening deal through the sheet of ?custom=1, so Burn is unavailable and Freeze and Flight can both be inspected.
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
    await page.goto(new URL('next.html?custom=1', env('PLAYABLE_URL')).href);
    await page.evaluate(deal => sessionStorage.setItem('kingdown.new-game-return', JSON.stringify({
      setup: 'both', level: 'casual', sideChoice: 'light', opponent: 'computer', options: { speed: 'fast' }, deal,
    })), deal);
    await openCustomSetup(page);
    await panel(page).getByRole('button', { name: 'Start match', exact: true }).click();
    const screen = page.locator('.play-game'), buttons = screen.locator('.play-turn-buttons');
    // The words of a chosen card stand on your scroll, and Cancel stands at the foot.
    const words = screen.locator('.play-reader'), cancel = screen.getByRole('button', { name: /^(?:Cancel|Close)\b/ });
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
        const armed = !!game.querySelector('.play-turn-slip:not([hidden]) .play-cancel-armed');
        const slip = armed ? box('.play-cancel-armed') : new DOMRect();
        // A control that the tray has put away (hidden or faded out) is not a target.
        const actions = [...game.querySelectorAll('.play-turn-buttons > button, .play-cancel-armed')]
          .filter(button => { const css = getComputedStyle(button); return css.visibility !== 'hidden' && +css.opacity > 0; })
          // The tray slides End turn up into place: measure where it comes to rest.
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
        const pile = game.querySelector('.play-card[data-top]')?.getBoundingClientRect(), hand = game.querySelector('.play-hand');
        return { tray: game.dataset.tray ?? '', row: actions.map(r => Math.round(r.y)), armed, page: !!game.querySelector('.spell-page'), turnPage: !!game.querySelector('.turn-page'),
          folded: 'folded' in game.dataset, pile: !!pile && hand.contains(document.elementFromPoint(pile.x + pile.width / 2, pile.y + pile.height / 2)),
          actions: actions.length, actionWidth: Math.min(...actions.map(r => r.width)),
          actionHeight: Math.min(...actions.map(r => r.height)),
          actionBottom: Math.max(...actions.map(r => r.bottom)), board: box('.play-board').width,
          // The painted valley runs past the screen edges and is clipped there: ask whether the screen can pan, and whether a control leaves it.
          overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth, (game.scrollLeft = 1e4, game.scrollLeft),
            ...[...game.querySelectorAll('button, .play-board, .play-card, .play-turn-slip, .play-reader')].map(node => node.getBoundingClientRect())
              .filter(r => r.width && r.height).map(r => Math.round(Math.max(-r.left, r.right - innerWidth)))),
          cards: cards.length, hitTitles, covers, overlap: Math.max(...boxes.map(overlap)) };
      });
      readings.push({ state, ...sample });
      console.log(width, state, JSON.stringify(sample));
      const at = width + 'px ' + state;
      assert.equal(sample.cards, 4, at);
      assert.ok(sample.tray, at + ' the match has its tray');
      assert.equal(sample.overlap, 0, at + ' Cancel/card or title intersection in square pixels');
      // A chosen piece folds the four cards into one pile (pile.ts). This script then opens the pile, and it stays open for the rest of the turn.
      assert.equal(sample.folded, state === 'piece selected', at + ' the cards fold for a piece, and stay open once you opened the pile');
      if (sample.folded) assert.ok(sample.pile, at + ' the pile can be pressed');
      // When no step is left, the turn page lies over the locked hand (turn-page.ts); every other state keeps each card tappable.
      if (!sample.folded) assert.equal(sample.hitTitles, sample.turnPage ? 0 : 4, at + ' tappable card titles (covered by ' + sample.covers.join(', ') + ')');
      assert.equal(sample.overflow, 0, at + ' horizontal overflow');
      const target = 44;
      assert.ok(sample.actionWidth >= target && sample.actionHeight >= target && sample.actionBottom <= height, at + ' action targets');
      // The board comes first: at 320 x 568 it keeps at least the 286 px that it had before the two versions were joined.
      if (width === 320) assert.ok(sample.board >= 286, at + ' board width ' + sample.board);
      // A card that cannot be used now opens as a page with Close in the place of End turn.
      assert.equal(sample.armed, state === 'Freeze' || state === 'Flight' || (state === 'Burn' && sample.page), at + ' Cancel or Close replaces End turn for a card');
    }
    await cancel.waitFor({ state: 'hidden' });
    await measure('idle');
    const hand = screen.locator('.play-hand');
    await hand.getByRole('button', { name: 'Burn', exact: true }).click();
    await words.filter({ hasText: 'No enemy stands on d4, e4, d5 or e5.' }).waitFor();
    await measure('Burn');
    await square('e2').click();
    await screen.locator('.play-square[aria-selected="true"][aria-label^="e2 "]').waitFor();
    await measure('piece selected');
    // The first press on the pile opens it and plays no card: the piece is chosen as before.
    await page.waitForTimeout(DOUBLE_TAP);
    await screen.locator('.play-card[data-top]').click();
    await page.waitForFunction(() => !('folded' in document.querySelector('.play-game').dataset));
    assert.equal(await cancel.isVisible(), false, width + 'px the press that opens the pile chooses no card');
    await square('e4').click();
    await screen.locator('.play-reader').filter({ hasText: /e2.*e4|to e4/ }).waitFor({ state: 'attached' }); // End turn stands in its place on the table
    await cancel.waitFor({ state: 'hidden' });
    assert.equal(await screen.getAttribute('data-state'), 'draft');
    assert.ok(await buttons.getByRole('button', { name: 'End turn', exact: true }).isEnabled());
    await measure('e2–e4');
    await buttons.getByRole('button', { name: 'Undo', exact: true }).click();
    await ready();
    await cancel.waitFor({ state: 'hidden' });
    await measure('undo');
    for (const [card, cost] of [['Freeze', 'You can still move'], ['Flight', 'empty square in your half']]) {
      await hand.getByRole('button', { name: card, exact: true }).click();
      await words.filter({ hasText: cost }).waitFor();
      await measure(card);
      await cancel.click();
    }
    await square('e2').click();
    await square('e4').click();
    await buttons.getByRole('button', { name: 'End turn', exact: true }).click();
    await screen.locator('.match-scroll .scroll-move').nth(1).waitFor({ state: 'attached' });
    await ready();
    await measure('first reply');
    // Look back, Undo, End turn, Cancel and Close stand in one row at the foot: a thumb never has to look for them.
    const rows = readings.flatMap(reading => reading.row);
    assert.ok(rows.length && Math.max(...rows) - Math.min(...rows) <= 8, width + 'px the buttons at the foot stand in one row: ' + JSON.stringify(rows));
    assertNoErrors(errors);
    await context.close();
  }
} finally {
  await browser.close();
}
