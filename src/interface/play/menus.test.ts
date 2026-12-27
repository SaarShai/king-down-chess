import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { aboutLinks, gameMenu, settingsSheet, SETTING_ORDER, supportsVibration, swipeSheet } from './menus';
import { setFxMotion } from './fx';
import { boardOverride, customSetupEnabled, shownBoardStyle } from './new-game';
import { homeText, summaryLine } from './home';
import { guideCounts, guideEntries, kingBlocks, neighbours, pieceGroups } from './guide';
import { KINGS } from '../../rules/engine';

// In the app the public pages are on the site, not in the app files (iOS need P1).
vi.mock('../../platform', async importOriginal => ({ ...await importOriginal<typeof import('../../platform')>(), apiOrigin: 'https://kingdown.test' }));
const source = (name: string) => readFileSync(`src/interface/${name}`, 'utf8');

it('shows the same settings at Home and in the game, no choice of a board style and none of a motion speed', () => {
  expect(SETTING_ORDER).toEqual(['pieces', 'coords', 'danger', 'sound', 'music', 'crowd', 'voices', 'vibration', 'pause']);
  // The Think pause switch (ai/pace.ts) is one more row of the same list, so both places show it.
  expect(source('play/menus.ts')).toContain('pause: switchSetting(text.thinkPause, s.thinkPause, s.setThinkPause)');
  expect(source('play/texts.ts')).toContain("thinkPause: 'Pause before Bot moves'");
  expect(settingsSheet).toBeTypeOf('function');
  expect(gameMenu).toBeTypeOf('function');
  const menus = source('play/menus.ts');
  expect(menus.match(/append\(\.\.\.controls\(s\)\)/g)).toHaveLength(1);
  // A match shows four switches in its menu, and the other rows closed under them.
  expect(menus).toContain("const QUICK: readonly Setting[] = ['sound', 'music', 'voices', 'danger'];");
  expect(menus).toContain('rows.append(...controls(s, true, o.table ? false : undefined))');
  expect(menus).toContain("const settings = el('details', 'menu-preferences')");
  // The game has one look, Pixel (owner, 26 December): no menu offers or names another.
  expect(menus + source('play/texts.ts')).not.toMatch(/styleSetting|Board style|Papercraft|'Painted'/);
  expect(menus).toContain("button(text.guide, { icon: 'learn', onPress: o.onGuide })");
  expect(menus).toContain('if (o.onHistory) exits.append(button(text.history, { onPress: o.onHistory }))');
  expect(menus).toContain("button('Piece names', { onPress: o.onNames })");
  // The menu of a match has four plates; the names wait under "More settings".
  expect(menus).toContain('if (names && !o.table) exits.append(names);');
  expect(menus).not.toMatch(/Learn the pieces|Field Guide|Saves and leaves/);
  expect(source('play/texts.ts')).toContain("guide: 'Guide'");
  expect(source('play/main.ts')).toContain("onGuide: ended || screen.hasAttribute('data-log') ? () => closeMenu(openGameGuide) : undefined");
  expect(menus).not.toContain('handView');
  // One speed for everybody (owner, 26 December): a saved "off" or "fast" does nothing, and only the system's "reduce motion" stops the movement.
  const main = source('play/main.ts');
  expect(menus).not.toMatch(/text\.motion|setMotion|speeds\(/);
  expect(main).toContain("const motion = 'normal' as Pace;");
  expect(main).not.toContain('kept.pace');
  expect(main).toContain("const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;\n  setInterfaceMotion(motion, reduce);\n  setFxMotion(motion, reduce);");
});

it('dismisses mobile sheets on a downward flick or long drag, never on cancel, capture loss, or a stale flick', () => {
  const head = Object.assign(new EventTarget(), { setPointerCapture: vi.fn(), closest: () => null });
  const dialog = Object.assign(new EventTarget(), { open: true, offsetHeight: 400, style: { translate: '' } });
  const close = vi.fn();
  const point = (type: string, y: number, ms: number, id = 1) => {
    const event = Object.assign(new Event(type), { pointerId: id, clientY: y, button: 0, isPrimary: true });
    Object.defineProperty(event, 'timeStamp', { value: ms }); head.dispatchEvent(event);
  };
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  setFxMotion('off', true);
  try {
    swipeSheet(dialog as unknown as HTMLDialogElement, head as unknown as HTMLElement, close);
    for (const end of ['pointercancel', 'lostpointercapture']) {
      point('pointerdown', 80, 10); point('pointermove', 300, 50); point(end, 300, 60); point('pointerup', 300, 61);
    }
    point('pointerdown', 80, 10); point('pointermove', 110, 30); point('pointerup', 110, 230);
    expect(close).not.toHaveBeenCalled();
    point('pointerdown', 80, 10); point('pointermove', 110, 30); point('pointerup', 110, 35);
    point('pointerdown', 80, 10); point('pointermove', 280, 600); point('pointerup', 280, 900);
    expect(close).toHaveBeenCalledTimes(2);
    expect(dialog.style.translate).toBe('');
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    point('pointerdown', 80, 10); point('pointermove', 300, 40); point('pointerup', 300, 50);
    expect(close).toHaveBeenCalledTimes(2);
  } finally { setFxMotion('normal', false); vi.unstubAllGlobals(); }
});
it('iOS need P1: the About links use the public origin', () => {
  expect(aboutLinks()).toEqual([
    { name: 'Privacy', href: 'https://kingdown.test/privacy.html' },
    { name: 'Terms', href: 'https://kingdown.test/terms.html' },
    { name: 'Support', href: 'https://kingdown.test/support.html' },
    { name: 'Credits', href: 'https://kingdown.test/credits.html' },
  ]);
});
it('owner playtest: true level lines and "Your side"', () => {
  expect(homeText.levels).toEqual({
    casual: 'Best for a first match.',
    clever: 'A tougher opponent that still makes mistakes.',
    club: 'The strongest opponent.',
  });
  expect(Object.values(homeText.levels).join(' ')).not.toMatch(/mistakes often/);
  expect(homeText.side).toBe('Your side');
  // Owner, 2026-11-29: one New game button; the New Game sheet switches between Bot and Friend.
  expect(source('play/home.ts')).not.toContain('home-friend-btn');
  expect(source('play/home.ts')).toContain('secondary.append(newGame)');
  expect(summaryLine({ level: 'casual', setup: 'pieces' })).toBe('Friendly · You start');
  expect(summaryLine({ level: 'clever', setup: 'both' })).toBe('Focused · With powers and cards');
});
it('launch decision 29: the Guide lists come from the content', () => {
  const groups = pieceGroups();
  expect(groups.map(group => group.name)).toEqual(['New pieces', 'Chess pieces']);
  expect(groups.flatMap(group => group.entries).length).toBe(guideEntries('Pieces').length);
  expect(groups[0].entries.length).toBeGreaterThan(0);
  const blocks = kingBlocks();
  expect(blocks.map(block => block.king)).toEqual(Object.keys(KINGS));
  // Each power shows one time, in the block of its own king.
  const shown = blocks.flatMap(block => block.powers.map(power => power.id));
  expect(new Set(shown).size).toBe(shown.length);
  expect(shown.sort()).toEqual(guideEntries('Kings and powers').map(power => power.id).sort());
  expect(guideCounts()).toEqual({ 'Pieces': '12 pieces', 'Kings and powers': '6 kings · 12 powers', 'Cards': `${guideEntries('Cards').length} cards`, 'How a turn works': '5 steps' });
  // Previous and Next stop at the ends of a section.
  const cards = guideEntries('Cards');
  expect(neighbours('Cards', cards[0].id)).toEqual({ previous: undefined, next: cards[1] });
  expect(neighbours('Cards', cards.at(-1)!.id)).toEqual({ previous: cards.at(-2), next: undefined });
});
it('launch decision 45: home does not wait for the board code or the symbol files', () => {
  const main = source('play/main.ts');
  // Only types come from the board code at load time; the code itself is a dynamic import.
  expect(main).toMatch(/^import type \{[^}]*\} from '\.\.\/board-api';$/m);
  expect(main).not.toMatch(/^import \{[^}]*\} from '\.\.\/(\.\.\/render\/sfx|board-api)';$/m);
  expect(main).toMatch(/import\('\.\.\/board-api'\)/);
  expect(main).toMatch(/^shell\.start\(\);$/m);
  expect(main).not.toMatch(/symbolsReady\.then\(\(\) => shell\.start\(\)\)/);
});
it('puts the opening board beside the actions on short landscape screens', () => {
  const wide = source('play/table-home.css').split('@media (orientation: landscape) and (max-height: 610px)')[1].split('@media')[0];
  expect(wide).toMatch(/\.seal-board\s*\{[^}]*grid-area: 1\/1\/4;[^}]*72dvh/);
  expect(wide).toMatch(/\.seal-commit, \.home-start\s*\{ grid-area: 2\/2;/);
});
it('keeps Start game and both invite buttons inactive while choosing a power or card', () => {
  const setup = source('play/setup-table.ts');
  expect(setup).toContain('foot.append(start); table.append(head, body, foot)');
  expect(setup).toContain('head.inert = body.inert = foot.inert = true');
  expect(setup).toContain('head.inert = body.inert = foot.inert = false');
  // One way out of every sheet: the round X.
  expect(setup).toContain('const dismiss = closeX(text.close, closeChoice);');
  expect(setup).not.toContain("button('Done'");
  expect(setup).toContain('if (choice || closing) return;');
  expect(setup).toContain('if (busy || choice || closing) return;');
});
it('keeps iOS safe areas and has no persistent shell bar', () => {
  const components = source('ui/components.css'), shell = source('play/shell.css'), tokens = source('ui/tokens.css');
  expect(components).toMatch(/html\s*\{[^}]*-webkit-text-size-adjust:\s*100%/);
  expect(components).toMatch(/-webkit-touch-callout:\s*none/);
  expect(components).toMatch(/user-select:\s*none/);
  // A double press marks no words on any screen; what a player types stays text.
  expect(components).toMatch(/^body, dialog \{ -webkit-user-select: none; user-select: none; \}$/m);
  expect(components).toMatch(/^input, textarea, \[contenteditable\] \{ -webkit-user-select: text; user-select: text; \}$/m);
  expect(tokens).toMatch(/--safe-top:\s*env\(safe-area-inset-top/);
  expect(shell + source('play/menus.css')).not.toContain('--daylight-bar');
  expect(shell + source('play/shell.ts')).not.toContain('shell-nav');
});
it('staging 2026-11-22: an online game names the opponent, not the bot, in the square descriptions', () => {
  expect(source('play/main.ts')).toContain("cell.setAttribute('aria-description', gameWords(descriptions.join(' ')))");
});

it('a press moves only the lower brass edge of the main button: no box, outline, transform or layout change, no reduced motion, no disabled button', () => {
  const components = source('ui/components.css');
  const block = components.match(/@media \(prefers-reduced-motion: no-preference\) \{\n\s*(:root[^{]*)\{([^}]*)\}\n\}/);
  expect(block?.[1].trim()).toBe(":root:not([data-motion='reduce']) .kd-button[data-kind='main']:not(:disabled, [aria-disabled='true']):active");
  const [edges, moves] = block![2].trim().replace(/;$/, '').split('; ');
  // The 2 px bronze edge of --main-depth rises 2 px, over a light lip; the pressed top shade stays.
  expect(edges).toBe('box-shadow: inset 0 -2px 0 #f7e3b0, inset 0 -4px 0 #9a6f2c, 0 1px 2px -1px #3c280a8c, var(--main-pressed)');
  expect(moves).toBe('transition: box-shadow 90ms ease-out');
  // The plain press stays for reduced motion, and the disabled plate has no depth.
  expect(components).toContain(".kd-button[data-kind='main']:not(:disabled, [aria-disabled='true']):active { box-shadow: var(--main-pressed); }");
  expect(components).toMatch(/\.kd-button\[data-kind='main'\]:is\(:disabled, \[aria-disabled='true'\]\) \{[^}]*box-shadow: none/);
});

it('dev-gates power-user New Game customizers behind ?custom=1 and hides Vibration on non-haptic desktop', () => {
  expect(customSetupEnabled('')).toBe(false);
  expect(customSetupEnabled('?custom=0')).toBe(false);
  expect(customSetupEnabled('?custom=1')).toBe(true);
  expect(customSetupEnabled('?foo=bar&custom=1')).toBe(true);
  // Pixel is the look (26 December: saved.ts gives no other). For our tests ?board=painted / ?board=classic and the Classic style turn Papercraft off; no WebGL2 draws Classic in its place.
  expect(shownBoardStyle('')).toBe('pixel');
  expect(shownBoardStyle('', undefined, false)).toBe('pixel');
  expect(shownBoardStyle('', 'paper', true)).toBe('paper');
  expect(shownBoardStyle('', 'classic', true)).toBe('classic');
  expect(shownBoardStyle('', 'paper', false)).toBe('classic');
  expect(shownBoardStyle('?board=painted')).toBe('classic');
  expect(shownBoardStyle('?board=classic', 'paper', true)).toBe('classic');
  expect(shownBoardStyle('?custom=1&board=paper')).toBe('paper');
  expect(shownBoardStyle('?board=paper', 'classic', true)).toBe('paper');
  // Pixel: the style of the game or ?board=pixel. Its board needs no WebGL2.
  expect(shownBoardStyle('', 'pixel', false)).toBe('pixel');
  expect(shownBoardStyle('?board=pixel', 'paper', false)).toBe('pixel');
  expect(shownBoardStyle('?board=painted', 'pixel', true)).toBe('classic');
  expect(boardOverride('')).toBe(null);
  expect(boardOverride('?board=painted')).toBe('classic');
  expect(boardOverride('?board=paper')).toBe('paper');
  expect(boardOverride('?board=pixel')).toBe('pixel');
  expect(boardOverride('?figures=pixel')).toBe('pixel');
  expect(boardOverride('?figures=pixel&board=paper')).toBe('paper');
  expect(boardOverride('?board=other')).toBe(null);
  expect(supportsVibration()).toBe(false);
  const setup = source('play/setup-table.ts');
  expect(setup).toContain('const custom = customSetupEnabled();');
  // Without Powers every king plays the same, so there is nothing to choose.
  expect(setup).toContain('const staticSeat = friend || !hasPowers(draft.setup);');
  const menus = source('play/menus.ts');
  expect(menus).toContain("if (name === 'vibration' && !supportsVibration()) row.hidden = true;");
});

it('sets data-skin=paper before first paint in next.html and wires graceful WebGL2 fallback in board-api', () => {
  const html = readFileSync('next.html', 'utf8');
  expect(html).toContain("root.setAttribute('data-skin', 'paper')");
  expect(html).toContain("html[data-skin='paper'] { background: #071c22; }");
  expect(html).not.toContain('kingdown.board-style');
  expect(html).toContain("board !== 'painted' && board !== 'classic'");
  const boardApi = source('board-api.ts');
  expect(boardApi).toContain('onEngineFallback?: (error: unknown) => void');
  expect(boardApi).toContain('delete element.dataset.engine; try { options.onEngineFallback?.(error); }');
});

it('wires /?try=<piece> spotlight launch in main.ts', () => {
  const main = source('play/main.ts');
  expect(main).toContain('const tried = tryDraftFromSearch(location.search, { options });');
  // The address keeps ?try while the scene is open, for a reload (finish/route.ts).
  expect(main).toContain('if (tried) openTry(tried, sceneReload)');
  // After a try scene, Play a full match takes back the choices from before the link; the try writes none.
  expect(main).toContain('const accepted = () => beforeTry ?? { setup, level, sideChoice, options };');
  expect(main).toContain("beforeTry = 'spotlight' in freshDraft ? accepted() : null;");
});
it('a card tile holds the 16:9 box of its picture before the picture loads: its one column fills the tile', () => {
  const menus = source('play/menus.css');
  // .kd-button centres its content (justify-content: center): the column of a tile then takes the width of the label
  // until the picture loads, and the sheet grows and moves under the pointer (28 to 300 px on the first open).
  expect(menus.match(/\.panel-card\.kd-button \{([^}]*)\}/)?.[1]).toContain('justify-content: stretch;');
  expect(menus).toContain('.panel-card img { width: 100%; aspect-ratio: 16 / 9;');
});
