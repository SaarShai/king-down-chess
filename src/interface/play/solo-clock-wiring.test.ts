import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
const css = ['play.css', 'reading-b.css', 'paper-skin-hud.css'].map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');
const runs = main.slice(main.indexOf('const clockRuns'), main.indexOf('/** Both sides have played one turn'));

it('Speed Play: the clock runs only while the board takes the player\'s input', () => {
  for (const gate of ['!ended', '!thinking', '!arrangement', '!fault', '!playingAction', '!boardReplay.running', 'enteredAt !== undefined', '!document.hidden', "!document.querySelector('dialog[open]')", 'game.pos.turn === player'])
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
  expect(main).toMatch(/addEventListener\('visibilitychange', \(\) => \{ if \(!clock\) return; clockFrame\(\);/);
  expect(main).toMatch(/addEventListener\('pagehide', \(\) => \{ if \(clock/);
  expect(main).toContain('const solo = !onlineActive && !gauntletActive && !trySpotlight;');
});

it('Speed Play: the clock is no tap target and has a low-time and a reduced-motion rule', () => {
  expect(css).toMatch(/\.play-clock \{[^}]*pointer-events: none/);
  expect(css).toMatch(/\.play-clock\[data-low='true'\]/);
  expect(css).toMatch(/prefers-reduced-motion: no-preference\) \{\s*:root:not\(\[data-motion='reduce'\]\) \.play-clock\[data-low='true'\] \.play-clock-icon \{ animation/);
});
