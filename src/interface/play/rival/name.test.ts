import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'rolldown/utils';
import { expect, it } from 'vitest';
import { kingLabel, text } from '../texts';

const source = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
const pick = (start: string) => source.split('\n').find(line => line.trimStart().startsWith(start))!;
/** The name row of a match as main.ts writes it, before the portrait code has loaded. */
function row(known: Record<string, unknown>) {
  const code = ['const rivalName =', 'const oppName =', "who.append(el('small', 'opponent-clock'"].map(pick).join('\n');
  const parts: string[] = [];
  runInNewContext(transformSync('main.ts', code + '\nwho.append(oppName);').code, {
    screen: { dataset: { puzzle: known.dailyHeader ? 'daily' : undefined } }, text, kingLabel, onlineActive: false, gauntletActive: false, trySpotlight: null, gauntletBoss: null, gauntletPrompt: known.dailyHeader ? 'Mate in 1.' : null, gameLevel: 'casual', cpu: () => 1, game: { rules: { kings: [null, null] } },
    el: (_tag: string, _name: string, words: string) => words, who: { append: (words: string) => parts.push(words) }, ...known,
  });
  return parts.reverse();
}

it('names the king and the level in the plain row, so a match without the portrait reads the same', () => {
  expect(row({})).toEqual(['Shadow King', 'Friendly']);
  expect(row({ cpu: () => 0, gameLevel: 'club' })).toEqual(['Spirit King', 'Fierce']);
  expect(row({ game: { rules: { kings: [null, { king: 'Frost', power: 'Freeze' }] } } })).toEqual(['Frost King', 'Friendly']);
  expect(row({ dailyHeader: true, gauntletActive: true, game: { rules: { kings: [null, { king: 'Mud', power: 'March' }] } } })).toEqual(['Earth King', '']);
  expect(row({ gauntletActive: true, gauntletBoss: { title: 'Vanguard', tier: 'Battle 1' } })).toEqual(['Vanguard', 'Battle 1']);
});
