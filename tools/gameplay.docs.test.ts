import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { legalMoves } from '../src/rules/engine';
import { SURFACES } from '../src/rules/game-config';
import { pieceOfId } from '../src/rules/registry';
import { DEFAULT_RULES, type Rules } from '../src/rules/rules';
import { fromFen, toLan } from '../src/rules/setup';

const rules = readFileSync('docs/RULES.md', 'utf8');
const decisions = readFileSync('docs/gameplay/DECISIONS.md', 'utf8');

function beastLimit(text: string) {
  const rows = text.split('\n').filter(line => line.startsWith('| **Beast** |'));
  expect(rows).toHaveLength(1);
  const limit = rows[0].match(/up to (\d+) captures in one turn/);
  if (limit) return Number(limit[1]);
  expect(rows[0]).toContain('may keep capturing');
  return 0;
}

function defaultLimit(profile: Readonly<Rules>) {
  expect(profile.beastChains).toBe(true);
  return 'beastChainMax' in profile ? profile.beastChainMax : 0;
}

it('checks the Beast row against the registered move, defaults and each surface', () => {
  const beast = pieceOfId('beast');
  expect(beast?.hooks).toContain('chain');
  expect(beast?.ruleKeys).toContain('beastChains');
  const limit = beastLimit(rules);
  expect(defaultLimit(DEFAULT_RULES)).toBe(limit);
  for (const surface of Object.values(SURFACES)) expect(defaultLimit(surface.armyRules)).toBe(limit);
  const decision = decisions.split('## KD-2026-12-12-BEAST-03\n')[1].split('\n## ')[0];
  expect(decision).toContain('· Ship');
  expect(decision).toContain('“cap at 3”');
  if ('beastChainMax' in DEFAULT_RULES) {
    expect(beast?.ruleKeys).toContain('beastChainMax');
    expect(limit).toBe(3);
  }
});

it('offers exactly the documented safe stops on a four-capture route', () => {
  const pos = fromFen('7k/pppp4/S7/8/8/8/8/7K w - - 0 1');
  const route = ['Sa6xa7', 'Sa6xa7xb7', 'Sa6xa7xb7xc7', 'Sa6xa7xb7xc7xd7'];
  const moves = legalMoves(pos, 'captures').map(m => toLan(pos, m));
  expect(moves.filter(m => m.startsWith(route[0]))).toEqual(route.slice(0, beastLimit(rules) || route.length));
});
