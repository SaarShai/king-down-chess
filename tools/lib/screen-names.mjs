// The places and names that the browser checks press on Home and in a match. One list: a renamed part is repaired here, not in 25
// checks. It holds no assertion; each check says what must be true. The class names of Home are those of home-setup.ts.
import { sheetRests } from './checks.mjs';

/** A sheet that opens under a finger takes no second press at the same place for half a second (play/double-hit.ts). */
export const DOUBLE_TAP = 520;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

/** A player who has finished one match: Home then shows the two switches, the clock and the plates of the kings. */
export const RETURNING = { 'kingdown.solo-launch-seen': '1', 'kingdown.progress': JSON.stringify({ games: 1 }) };
/** Opens each page of this page or context as that player. A stored value of the check stays. */
export const returning = target => target.addInitScript(marks => {
  for (const [key, value] of Object.entries(marks)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
}, RETURNING);

export const HOME = '.play-home:not(.shell-departing)';
export const home = page => page.locator(HOME);
/** The one gold button of Home. */
export const PLAY = '.home-quick';
export const play = page => home(page).locator(PLAY);
/** The saved match on Home: the whole card is Continue. */
export const RESUME = '.home-resume';
/** Beside a saved match (New match) or rows of games (Change match): shows the switches and the plates of the next match. It opens no dialog. */
export const NEW_MATCH = '.home-side-new, .home-change';
/** `name`: powers, cards or clock. Powers and Cards are switches; the clock opens its times. */
export const tile = (page, name) => page.locator(`${HOME}:not([data-hall]) .home-tile[data-tile=${name}]`)
  .or(page.locator(`dialog.look-page[open] [data-key="${name}"]`));
/** `seat`: own or other. */
export const plate = (page, seat) => home(page).locator(`.home-plate[data-seat=${seat}]`);
/** The page of a plate or of the clock, inside the wood. */
export const choice = page => home(page).locator('.home-choice:visible');
export const done = page => home(page).locator('.home-done:visible');

/** The sheet of a match with a friend. With ?custom=1 it is also the sheet of a match against the Bot, with the piece pool. */
export const PANEL = 'dialog.new-game-panel[open]';
export const panel = page => page.locator(PANEL);
export const CUSTOM_NEW_GAME = '.home-hero-new, .home-side-new';
export const openCustomSetup = async page => { await home(page).locator(CUSTOM_NEW_GAME).locator('visible=true').first().click(); await panel(page).waitFor(); await sheetRests(page); };

/** Home with the choices of a Bot match in sight. A saved match stands in their place until New match is pressed. */
export async function showSetup(page) {
  const line = home(page).locator('[data-stone=line]');
  await tile(page, 'powers').or(home(page).locator(NEW_MATCH)).or(line).locator('visible=true').first().waitFor();
  if (await line.isVisible()) {
    await line.click();
    await tile(page, 'powers').waitFor();
    await sheetRests(page);
    return;
  }
  if (!await tile(page, 'powers').isVisible()) await home(page).locator(NEW_MATCH).locator('visible=true').first().click();
  await tile(page, 'powers').waitFor();
}
export const isOn = async (page, name) => await tile(page, name).getAttribute('aria-checked') === 'true';
export async function turn(page, name, on) { if (await isOn(page, name) !== on) await tile(page, name).click(); }
export async function closeChoice(page) { await done(page).click(); await choice(page).waitFor({ state: 'hidden' }); }
/** `king`: Flame, Frost, Shadow, Mud, Stratus or Spirit (rules/engine.ts). The plate shows its display name. */
export async function pickKing(page, seat, king) {
  await plate(page, seat).click(); await choice(page).locator(`[data-king="${king}"]`).first().click(); await closeChoice(page);
}
/** `level`: the word on the page, Friendly, Focused or Fierce. */
export async function pickLevel(page, level) {
  await plate(page, 'other').click(); await choice(page).getByRole('radio', { name: level, exact: true }).click(); await closeChoice(page);
}

/** Reloads this page as that player and starts the match that Home shows. */
export async function startBotMatch(page) {
  await page.evaluate(marks => { for (const [key, value] of Object.entries(marks)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value); }, RETURNING);
  await page.reload(); await showSetup(page);
  const start = page.locator('dialog.look-page[open] [data-key="play"]');
  if (await start.isVisible()) await start.click();
  else await play(page).click();
}

/** What a match has. The two scrolls show the last move of each side, or the list of all moves. */
export const LOOK_BACK = 'Look back', EARLIER = 'Earlier', LATER = 'Later', NOW = 'Now', CLOSE_LIST = 'Close';
/** A move waits on the board and another piece is tapped: the move stays, and these words name the way back. */
export const UNDO_FIRST = /Undo first|Undo to change it/;
/** After a match against the Bot. A friend must agree first, so there it is Rematch. */
export const AGAIN = 'Play again', REMATCH = 'Rematch';
export const foot = page => page.locator('.play-game .play-foot');
/** The menu of a match: it leads to the choices on Home. */
export const NEW_MATCH_ITEM = 'New match';
/** The whole Guide stands in the menu of a match. */
export async function guideFromMenu(page) {
  await button(page.locator('.play-opp'), 'Menu').click();
  const menu = page.locator('dialog.game-menu-dialog[open]'); await menu.waitFor(); await page.waitForTimeout(DOUBLE_TAP);
  await button(menu, 'Guide').click();
}
/** The sign on your scroll plays the clip of the chosen piece, card or power; "Full rules" there opens its page in the Guide. */
export async function guideFromScroll(page, name) {
  await button(page.locator('.play-game'), `See how ${name} works`).click();
  const clip = page.locator('dialog.clip-window[open]');
  await clip.getByRole('heading', { name, exact: true }).waitFor(); await page.waitForTimeout(DOUBLE_TAP);
  await button(clip, 'Full rules').click();
}
/** Menu, Resign, and Resign again in the question. Each sheet opens under the finger, so each press waits out the double tap. */
export async function resign(page) {
  const item = where => where.getByRole('button', { name: 'Resign', exact: true });
  await button(page, 'Menu').click();
  const menu = page.locator('dialog.game-menu-dialog[open]'); await menu.waitFor(); await page.waitForTimeout(DOUBLE_TAP);
  await item(menu).click();
  const question = page.getByRole('dialog', { name: 'Resign this match?' }); await question.waitFor(); await page.waitForTimeout(DOUBLE_TAP);
  await item(question).click();
}
