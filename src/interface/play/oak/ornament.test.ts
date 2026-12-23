import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

it('counts the ornament from the game box, which starts lower under a puzzle or a Gauntlet strip', () => {
  const match = css('./match.css'), ornament = /\.play-own::before \{([^}]*)\}/.exec(match)![1];
  expect(ornament).toContain('position: fixed');
  expect(ornament).toMatch(/top: calc\(var\(--safe-top, 0px\) \+ var\(--strip, 0px\) \+ var\(--board-y\)/);
  // The same strip that moves the box itself.
  expect(match).toMatch(/\.play-game\[data-puzzle\], &\[data-gauntlet=on\] \.play-game \{\s*--strip: var\(--gauntlet-bar\);/);
  expect(css('../table-journey.css')).toContain('.play-game[data-puzzle] { top: calc(var(--safe-top) + var(--gauntlet-bar)); }');
  expect(css('../../gauntlet/gauntlet.css')).toMatch(/:root\[data-gauntlet='on'\] \.play-game \{\s*top: calc\(var\(--safe-top, 0px\) \+ var\(--gauntlet-bar\)\);/);
});
