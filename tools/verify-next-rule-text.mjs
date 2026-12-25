// Rule text on the new page (rules-round page item 3): the page of your king in a match with a friend shows the rules
// that the game uses, power by power, and the Guide entries of Death Touch, Freeze and Flight show at a phone and a desktop
// size, with no cut word and no sideways overflow. The Guide (owner, 2026-12-04) has its own approved words
// (tools/field-guide/scenes.json): Death Touch and Flight keep a line for the repaired rule. Unit tests hold the
// words; this check holds the page.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';
import { releaseDriver } from './lib/release-browser.mjs';
import { panel } from './lib/screen-names.mjs';
const repo = fileURLToPath(new URL('../', import.meta.url));
const { outputFiles: [bundle] } = await build({
  stdin: { resolveDir: repo, contents: `export { POWERS_BALANCED, DEFAULT_RULES, BUILT } from './src/rules/engine.ts'; export { powerText, ruleLine } from './src/powers-ui.ts';` },
  bundle: true, platform: 'node', format: 'esm', write: false, loader: { '.svg': 'text', '.webp': 'text', '.png': 'text' },
});
const { POWERS_BALANCED, DEFAULT_RULES, BUILT, powerText, ruleLine } = await import('data:text/javascript;base64,' + Buffer.from(bundle.contents).toString('base64'));
const browser = await launch();
const NEXT = new URL('next.html', env('PLAYABLE_URL')).href;
// Each word stays on one line, and nothing overflows sideways.
const whole = locator => locator.evaluate(node => {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    for (const word of text.textContent.matchAll(/[^\s-]+/g)) {
      const range = document.createRange(); range.setStart(text, word.index); range.setEnd(text, word.index + word[0].length);
      if (new Set([...range.getClientRects()].filter(r => r.height && r.width).map(r => Math.round(r.top))).size > 1) return `split: ${word[0]}`;
    }
  }
  return node.scrollWidth <= node.clientWidth + 1 || `overflow: ${node.scrollWidth} > ${node.clientWidth}`;
});
async function open(width, height, type) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await context.addInitScript(type => { localStorage.setItem('kingdown.solo-launch-seen', '1'); if (type) localStorage.setItem('kingdown.game-type', type); }, type);
  const page = await context.newPage(); trapErrors(page);
  return { page, context };
}
try {
  {
    // With Powers off both armies have their plain king, and no king can be chosen. With Powers on, each king gives the line of the rules.
    const { page, context } = await open(390, 844, 'pieces');
    const driver = releaseDriver(page, NEXT);
    await driver.openHome(); await driver.openFriendSetup();
    const setup = panel(page), powers = setup.getByRole('switch', { name: 'Powers', exact: true });
    // A stored game with pieces only keeps both switches off.
    for (const name of ['Powers', 'Cards']) assert.equal(await setup.getByRole('switch', { name, exact: true }).getAttribute('aria-checked'), 'false', name + ' is off');
    await powers.click();
    await setup.locator('button[data-focus="king"]').click();
    const note = page.locator('dialog[open] .power-rule');
    await note.waitFor();
    // New Game says capture, never take (setup-table.ts sentence): the line of the rules with the owner's words.
    const owner = words => words.replace(/\btakes\b/g, 'captures').replace(/\btaken\b/g, 'captured').replace(/\btake\b/g, 'capture');
    const used = BUILT.map(id => owner(ruleLine(powerText(id, { ...DEFAULT_RULES, ...POWERS_BALANCED }))));
    const pressed = () => page.locator('dialog[open] .king-pick[aria-pressed="true"]').evaluateAll(picks => picks.map(pick => pick.dataset.focus).join());
    const seen = [], chosen = await pressed();
    for (const choice of await page.locator('dialog[open] .king-pick').all()) {
      const id = (await choice.getAttribute('data-focus')).slice('power-'.length);
      seen.push(id);
      const expected = used[BUILT.indexOf(id)];
      assert.ok(expected, 'unknown power in the picker: ' + id);
      await choice.focus();
      assert.equal(await choice.getAttribute('aria-description'), expected, id);
      assert.ok((await note.textContent()).endsWith(expected), id + ' shows its rule on focus');
      assert.doesNotMatch(await note.innerText(), /\btak(?:e|es|en)\b/, 'the preview says capture');
      assert.equal(await pressed(), chosen, 'a look at a king does not choose him');
    }
    assert.deepEqual(seen.sort(), [...BUILT].sort(), 'the picker previews every built-in power');
    await note.scrollIntoViewIfNeeded(); await page.waitForTimeout(800); await shot(page, 'kings-with-rules-390');
    await page.keyboard.press('Escape');
    assert.equal(await setup.getByRole('switch', { name: 'Cards', exact: true }).getAttribute('aria-checked'), 'false', 'Powers changes only itself');
    await context.close();
  }
  for (const [width, height] of [[390, 844], [1280, 800]]) {
    const { page, context } = await open(width, height);
    // The six Kings opens one king; the king's two powers are tabs. A change draws a new book, and the old one leaves
    // with .shell-departing.
    for (const [king, name, line] of [['Shadow King', 'Death Touch', 'captures an enemy piece next to it without moving'], ['Frost King', 'Freeze'], ['Sky King', 'Flight', 'Any piece but your King']]) {
      await page.goto(NEXT + '#guide');
      const book = page.locator('.field-guide:not(.shell-departing)');
      await book.getByRole('toolbar', { name: 'Guide sections', exact: true }).getByRole('button', { name: 'Kings', exact: true }).click();
      await book.locator('nav.fg-rail').getByRole('button', { name: king, exact: true }).click();
      const power = book.locator('nav.fg-power-tabs').getByRole('button', { name, exact: true });
      if (await power.getAttribute('aria-pressed') !== 'true') await power.click();
      await book.getByRole('heading', { level: 2, name, exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector('.shell-departing'));
      const panel = book.locator('.fg-folio');
      if (line) assert.match(await panel.innerText(), new RegExp(line), `${name}: the Guide gives the line of the rule`);
      await page.waitForTimeout(300);
      assert.equal(await whole(panel), true, `${name} at ${width}: words stay whole and the entry fits`);
      await panel.locator('.fg-watch').scrollIntoViewIfNeeded();
      await shot(page, `guide-${name.toLowerCase().replace(' ', '-')}-${width}`);
    }
    await context.close();
  }
  assertNoErrors();
  console.log('ok next-rule-text: the page of a king gives the rules of the game; the Death Touch, Freeze and Flight entries of the Guide keep whole words at 390 and 1280');
} finally {
  await browser.close();
}
