import { env, shot, trapErrors, assertNoErrors } from './lib/checks.mjs';
import { releaseContext, releaseDriver, releaseEngines, releaseSignIn, releaseRequestFailures, resizeNotice, withReleaseSite } from './lib/release-browser.mjs';

const [address, pictures] = process.argv.slice(2);
if (pictures) process.env.PLAYABLE_OUT = pictures;
const origin = address || (process.env.PLAYABLE_URL && env('PLAYABLE_URL'));
const results = [];
const check = (label, pass, detail = '') => results.push(`${pass ? 'PASS' : 'FAIL'} ${label}${pass || !detail ? '' : ' :: ' + detail}`);

await withReleaseSite(origin, async url => {
  for (const [i, engine] of releaseEngines.entries()) {
    const touch = i === 1, device = touch ? 'phone' : 'desktop';
    const browser = await engine.launch();
    try {
      const context = await releaseContext(browser, url, touch ?
        { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } :
        { viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      page.setDefaultNavigationTimeout(20_000);
      const errors = trapErrors(page, touch ? resizeNotice : []); // the phone run is WebKit
      const bad = releaseRequestFailures(page);
      const driver = releaseDriver(page, url, touch);
      const ok = (point, pass, detail) => check(`${device} ${point}`, pass, detail);
      const picture = name => shot(page, `${device}-${name}`, { animations: 'disabled', timeout: 20_000 });
      try {
        await driver.openHome();
        ok('Home is the redesign', await driver.redesignedHome());
        ok('Home has one visible and accessible level-one heading named King Down',
          await page.locator('h1:visible').count() === 1 &&
          await page.getByRole('heading', { level: 1 }).count() === 1 &&
          await page.getByRole('heading', { level: 1, name: 'King Down', exact: true }).count() === 1);
        await picture('1-home');
        ok('Settings opens', await driver.openSettings());
        await picture('3-settings');
        ok(`Sign in from Settings offers ${releaseSignIn(url).join(', ')}`, await driver.openSignIn());
        ok('Facebook stays hidden', !await driver.hasFacebook());
        await picture('2-signin');
        ok('Not now returns to Settings', await driver.closeSignIn());
        await driver.closeSettings();
        ok('Guide opens from Learn with four sections', await driver.openGuide());
        for (const tab of driver.guideTabs) ok(`Guide section ${tab}`, await driver.selectGuideTab(tab));
        await picture('4-guide');
        await driver.backToHome();
        ok('Friend setup offers the link and keeps named invites off', await driver.openFriendSetup());
        ok('Friend setup hides More options in default MVP', await page.getByRole('button', { name: 'More options', exact: true }).count() === 0);
        ok('Get invite link opens sign-in choices from Friend setup', await driver.sendInviteLink());
        await picture('5-friend-signin');
        ok('setup stays after Not now', await driver.closeFriendSignIn());
        await driver.openHome();
        ok('the first Play opens the exercise on a board of 64 squares, with Skip', await driver.openFirstExercise());
        ok('Skip opens the match on a board of 64 squares', await driver.skipToMatch());
        ok('Guide opens from the menu of the match and closes', await driver.openBoardGuide());
        ok('Menu has its four plates, and Piece names under More settings before a move', await driver.openMenu(true));
        await page.keyboard.press('Escape');
        ok('e2 to e4 moves the pawn', await driver.movePawn());
        await picture('6-game');
        ok('Menu keeps its four plates while a move is staged, without Piece names', await driver.openMenu(false));
        await picture('7-menu');
        await page.keyboard.press('Escape');
        ok('End turn brings a move of the Bot', await driver.endTurn());
        await picture('8-reply');
        const pageErrors = errors.filter(message => message.startsWith('pageerror:'));
        assertNoErrors(pageErrors);
        ok('no page errors', true);
        ok('no failed requests', bad.length === 0, bad.join(' | '));
      } catch (error) {
        ok('run', false, error.message);
        await picture('fail').catch(() => {});
      }
    } finally { await browser.close(); }
  }
});
console.log(results.join('\n'));
process.exitCode = results.some(result => result.startsWith('FAIL')) ? 1 : 0;
