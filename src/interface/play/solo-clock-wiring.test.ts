import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
const css = ['play.css', 'reading-b.css', 'paper-skin-hud.css'].map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');
const runs = main.slice(main.indexOf('const clockRuns'), main.indexOf('/** Both sides have played one turn'));

it('Speed Play: the clock runs only while the board takes the player\'s input', () => {
  for (const gate of ['!ended', '!thinking', '!arrangement', '!fault', '!playingAction', '!boardReplay.running', 'enteredAt !== undefined', '!document.hidden', "!document.querySelector('dialog[open]')", 'game.pos.turn === player', '!(shown && shown === rivalGroup)'])
    expect(runs, gate).toContain(gate);
});

it('Speed Play: one increment per turn, right after the commit and before the save; the loss reads Out of time', () => {
  const finish = main.slice(main.indexOf('async function finish()'), main.indexOf('/** The computer\'s turn'));
  expect(finish.indexOf('draft.commit()')).toBeGreaterThan(-1);
  expect(finish.indexOf('clock.turnEnd(')).toBeGreaterThan(finish.indexOf('draft.commit()'));
  expect(finish.indexOf('clock.turnEnd(')).toBeLessThan(finish.indexOf('save(true)', finish.indexOf('draft.commit()')));
  expect(finish.match(/clock\.turnEnd\(/g)).toHaveLength(1);
  expect(main).toMatch(/const timeOut = \(\) => concede\(true\)/);
  expect(main).toContain('timedOutGame ? text.outOfTime');
});

it('Speed Play: a hidden page pauses and saves the clock; only a solo game has one', () => {
  // On Home the clock of the match rests, so a page that hides there has nothing to save.
  expect(main).toContain("const clockShown = () => !!clock && shell.route.place === 'game';");
  expect(main).toMatch(/addEventListener\('visibilitychange', \(\) => \{ if \(!clockShown\(\)\) return; clockFrame\(\);/);
  expect(main).toMatch(/addEventListener\('pagehide', \(\) => \{ if \(clockShown\(\)/);
  expect(main).toContain('const solo = !onlineActive && !gauntletActive && !trySpotlight;');
});

it('Speed Play: the clock is no tap target and has a low-time and a reduced-motion rule', () => {
  expect(css).toMatch(/\.play-clock \{[^}]*pointer-events: none/);
  expect(css).toMatch(/\.play-clock\[data-low='true'\]/);
  expect(css).toMatch(/prefers-reduced-motion: no-preference\) \{\s*:root:not\(\[data-motion='reduce'\]\) \.play-clock\[data-low='true'\] \.play-clock-icon \{ animation/);
});

// ----- The contrast of the clock text (WCAG AA, 4.5:1) --------------------------------------------------------------
const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
const lin = (c: number) => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
const rgb = (hex: string) => (hex.slice(1).match(/../g) ?? []).map(s => parseInt(s, 16));
const light = (c: number[]) => c.reduce((sum, v, i) => sum + lin(v) * [.2126, .7152, .0722][i], 0);
const contrast = (a: number[], b: number[]) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05);
const over = (ink: number[], ground: number[], alpha: number) => ink.map((v, i) => v * alpha + ground[i] * (1 - alpha));
/** The custom properties of each `<head> {` block (at the start of a line) of a token file. */
const props = (source: string, head: string): Record<string, string> => Object.fromEntries([...source.split(`\n${head} {`).slice(1).map(part => part.split('\n}')[0]).join('\n')
  .matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const daylight = props(`\n${readFileSync(new URL('../ui/tokens.css', import.meta.url), 'utf8')}`, ':root');
const paper = { ...daylight, ...props(`\n${readFileSync(new URL('./paper-skin-tokens.css', import.meta.url), 'utf8')}`, ":root[data-skin='paper']") };
/** A colour with its var() chain followed in the tokens of one skin. */
const resolve = (value: string, map: Record<string, string>): string => {
  const m = /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(value.trim());
  return !m ? value.trim() : m[1] in map ? resolve(map[m[1]], map) : m[2] ? resolve(m[2], map) : 'missing';
};
const rules = [...flat.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => ({ selector: m[1].trim(), body: m[2] }));
const values = (body: string, property: string) => [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`, 'g'))].map(d => d[1].trim());
/**
 * The darkest table ground measured under the clock text: the 5th percentile of the ground pixels in the caption box,
 * worst over 9 viewports from 320x568 to 1920x1080 (1024x600, compact form, clock in the lower right corner).
 */
const TABLE_UNDER_CLOCK = '#e0d8c3';

it('Speed Play: every clock text keeps 4.5:1 at the lowest opacity any clock rule sets, and a paused clock is quiet by colour', () => {
  const clockRules = rules.filter(r => r.selector.includes('play-clock'));
  const dim = Math.min(1, ...clockRules.flatMap(r => values(r.body, 'opacity')).map(Number).filter(n => !Number.isNaN(n)));
  // The row that holds the clock is dimmed only in the result state, where the clock is hidden (reading-b.css: visibility).
  for (const r of rules.filter(r => /\.play-turn\)?\s*(,|$)/.test(r.selector)))
    for (const o of values(r.body, 'opacity')) expect(Number(o) >= 1 || r.selector.includes("data-state='result'"), `.play-turn opacity ${o} in "${r.selector}"`).toBe(true);
  const PAPER = ":root[data-skin='paper']";
  const skins = [{ name: 'Daylight', map: daylight, grounds: ['var(--surface-page)'] }, { name: 'Paper', map: paper, grounds: ['var(--kd-table)', TABLE_UNDER_CLOCK] }];
  let checked = 0;
  for (const skin of skins) for (const groundValue of skin.grounds) {
    const ground = rgb(resolve(groundValue, skin.map));
    for (const r of clockRules.filter(r => skin.name === 'Paper' || !r.selector.startsWith(PAPER)))
      for (const value of values(r.body, 'color')) {
        const hex = resolve(value, skin.map);
        if (!/^#[0-9a-f]{6}$/i.test(hex)) continue; // a system colour in forced colours (Mark)
        checked++;
        expect(contrast(over(rgb(hex), ground, dim), ground), `${skin.name} on ${groundValue}: "${r.selector}" ${hex} at opacity ${dim}`).toBeGreaterThanOrEqual(4.5);
      }
  }
  expect(checked, 'the scan finds the clock colours').toBeGreaterThanOrEqual(15);
  // The paused digits are quiet by colour, and quieter than the running digits.
  const quiet = rules.find(r => r.selector === ".play-clock[data-running='false']:not([data-low='true']) .play-clock-row");
  expect(quiet, 'the paused digits have a colour rule').toBeDefined();
  const table = rgb(paper['--kd-table']);
  expect(contrast(rgb(resolve(values(quiet?.body ?? '', 'color')[0] ?? 'missing', paper)), table)).toBeLessThan(contrast(rgb(resolve('var(--kd-ink)', paper)), table));
});

it('Speed Play: the paused colour and the low colour change over 150 ms on the row that shows them', () => {
  const row = rules.find(r => r.selector === '.play-clock-row');
  expect(values(row?.body ?? '', 'transition')).toEqual(['color .15s linear']);
  // One transition only: a colour transition on the clock too would make the row's change lag behind it.
  expect(values(rules.find(r => r.selector === '.play-clock')?.body ?? '', 'transition')).toEqual([]);
  expect(main, 'paintClock sets the low and the running state').toMatch(/clockNode\.dataset\.low = String\(low\);\s*clockNode\.dataset\.running = String\(clock\.running\);/);
});

it('Speed Play: a paused clock in low time has a quiet cue in each skin and in forced colours, at 4.5:1 or more', () => {
  const PAUSED_LOW = ".play-clock[data-low='true'][data-running='false']";
  const colour = (selector: string) => values(rules.find(r => r.selector === selector)?.body ?? '', 'color')[0] ?? 'missing';
  const weight = (selector: string) => Number(values(rules.find(r => r.selector === selector)?.body ?? '', 'font-weight')[0]);
  const skins = [
    { name: 'Daylight', map: daylight, prefix: '', grounds: ['var(--surface-page)'] },
    { name: 'Paper', map: paper, prefix: ":root[data-skin='paper'] .play-game ", grounds: ['var(--kd-table)', TABLE_UNDER_CLOCK] },
  ];
  for (const skin of skins) {
    // One row colour serves both skins: the paper skin sets no row colour of its own.
    expect(rules.some(r => r.selector.startsWith(":root[data-skin='paper']") && r.selector.includes(PAUSED_LOW) && values(r.body, 'color').length)).toBe(false);
    const quiet = resolve(colour(`${PAUSED_LOW} .play-clock-row`), skin.map), loud = resolve(colour(`${skin.prefix}.play-clock[data-low='true']`), skin.map);
    expect(quiet, `${skin.name}: the paused low digits have a colour`).toMatch(/^#[0-9a-f]{6}$/i);
    expect(quiet.toLowerCase(), `${skin.name}: the paused low colour differs from the running low colour`).not.toBe(loud.toLowerCase());
    expect(weight(`${skin.prefix}${PAUSED_LOW} .play-clock-time`), `${skin.name}: the paused low digits are lighter`).toBeLessThan(weight(`${skin.prefix}.play-clock[data-low='true'] .play-clock-time`));
    for (const ground of skin.grounds) expect(contrast(rgb(quiet), rgb(resolve(ground, skin.map))), `${skin.name} on ${ground}`).toBeGreaterThanOrEqual(4.5);
  }
  // Forced colours: the paused low digits take the system's grey text, not Mark (the running low colour).
  const forced = flat.split('@media (forced-colors: active)').slice(1).join('\n');
  expect(forced).toContain(`${PAUSED_LOW} .play-clock-row { color: GrayText; }`);
});

it('the clock has one place of its own on the screen, not in the row of buttons that slides away', () => {
  expect(main).not.toMatch(/controls\.buttons\.(insertBefore|append)\(clockNode/);
  expect(main).toMatch(/screen\.append\([^;]*, \.\.\.clockNode \? \[clockNode\] : \[\]/);
  const own = readFileSync(new URL('./oak/clock.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(own).toMatch(/\.play-game > \.play-clock \{[^}]*position: absolute/);
  // Nothing on the screen may move it: no rule reads what is open or what waits.
  for (const [, selector, body] of own.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (/(?:^|;|\s)(?:left|top|bottom|right|translate|transform):/.test(body) && selector.includes('> .play-clock') && !selector.includes('-cap'))
      expect(selector, selector).not.toMatch(/data-(?:tray|state|reading|clock|low|running|free|gain)|:has/);
  // The words on the plate keep 4.5:1 while the clock runs, rests and burns.
  const ink = (hex: string, grounds: string[]) => grounds.forEach(ground => {
    expect(own, `${hex} on ${ground}`).toContain(hex); expect(own).toContain(ground);
    expect(contrast(rgb(hex), rgb(ground)), `${hex} on ${ground}`).toBeGreaterThanOrEqual(4.5);
  });
  ink('#fff2d8', ['#2b2320', '#17110f']); ink('#d2bd98', ['#2b2320', '#17110f']);
  ink('#fff4e6', ['#b3301a', '#7c1a0d', '#6b2316', '#4d130b']);
});

it('both times at once: the match can end on its own time, and only the new Home sets a second time', () => {
  expect(main).toContain("newClock(picked.speed ?? 'off', hallAsked() ? picked.whole : undefined)"); expect(main).toContain('if (clock?.lost(turnAt)) { timeOut(); return; }');
  // The turn plays what stands on the board only when its own time is over, not that of the match.
  expect(main).toMatch(/both\.whole && both\.whole\.leftMs < both\.leftMs \? both\.whole : both, quick = clock\.eachTurn && tick === both;[\s\S]*quick && tick\.leftMs <= 0 && \(!clockRuns\(\) \|\| playAtZero\(\)\)\) return;\s*if \(tick\.expired && !ended && liveGame\) timeOut\(\);/);
});
