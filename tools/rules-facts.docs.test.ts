import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { cardName } from '../src/powers-ui';
import { CANON, SURFACES } from '../src/rules/game-config';
import { ALWAYS_ON_POWERS, CARDS_LIST, FAIR_BAND, KINGS_LIST, PIECES, POWERS_LIST, RELEASED_DEAL } from '../src/rules/registry';
import { DEFAULT_RULES } from '../src/rules/rules';

const names = (rows: readonly { id: string; name: string }[], ids: readonly string[]) =>
  ids.map(id => rows.find(row => row.id === id)!.name);
const yes = (flag: boolean) => flag ? 'yes' : 'no';

it('checks the player-visible settings against the registry, game profiles and rule defaults', () => {
  const text = readFileSync('docs/RULES.md', 'utf8');
  const table = text.split('| Setting | Current game |\n')[1].split('\n\n')[0];
  const rows = table.split('\n').slice(1).map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
  const facts = Object.fromEntries(rows);
  expect(Object.keys(facts)).toHaveLength(rows.length);
  expect(CANON.fairBand).toEqual(FAIR_BAND);
  expect(CANON.releasedDeal).toEqual(RELEASED_DEAL);
  expect(CANON.alwaysOn).toEqual(ALWAYS_ON_POWERS);
  const pieces = PIECES.filter(p => p.status === 'pool');
  expect(pieces.map(p => p.letter).join('')).toBe(CANON.newTypes);
  expect(facts).toEqual({
    'Random lineup pool': CANON.pool,
    'New piece types': pieces.map(p => p.ui.label).join(', '),
    'Require two different new types when available': `Play: ${yes(SURFACES.play.twoNewTypes)}; Match: ${yes(SURFACES.match.twoNewTypes)}`,
    'Guard starts next to its king': yes(DEFAULT_RULES.guardNextToKing),
    'Bishops start on opposite colours': yes(DEFAULT_RULES.bishopsOppositeColours),
    'Kings and powers': KINGS_LIST.map(k => `${k.label}: ${names(POWERS_LIST, k.powers).join(' / ')}`).join('; '),
    'Powers allowed with cards': names(POWERS_LIST, ALWAYS_ON_POWERS).join(', '),
    'Cards in each shared deal': String(CANON.handSize),
    'Default deck': names(CARDS_LIST, FAIR_BAND).join(', '),
    'Full deck in catalogue order': RELEASED_DEAL.map(cardName).join(', '),
  });
});

it('checks the allowance of every power in the official reading', () => {
  const text = readFileSync('docs/RULES.md', 'utf8');
  const rows = text.split('| King | Power | Uses | Effect |\n')[1].split('\n\n')[0].split('\n').slice(1);
  const rules = { ...DEFAULT_RULES, ...CANON.baseRules };
  expect(rows.map(line => line.split('|').slice(1, 4).map(s => s.trim()))).toEqual(POWERS_LIST.map(power => [
    KINGS_LIST.find(k => k.id === power.king)!.label, power.name,
    power.usesRule && rules[power.usesRule] ? String(rules[power.usesRule]) : 'Always',
  ]));
});

it('separates dated decisions and their sources from the playable rules', () => {
  const rules = readFileSync('docs/RULES.md', 'utf8');
  expect(rules).not.toMatch(/§6|2026-\d\d-\d\d|^## .*Decisions/m);
  const decisions = readFileSync('docs/gameplay/DECISIONS.md', 'utf8');
  expect(decisions).not.toMatch(/\/research\/sim-[^\s)]+\.md/);
  const sections = decisions.split(/^## /m).slice(1);
  const seen = new Set<string>();
  for (const section of sections) {
    const id = section.split('\n')[0];
    expect(id).toMatch(/^KD-\d{4}-\d{2}-\d{2}-[A-Z0-9-]+$/);
    expect(seen.has(id), id).toBe(false);
    seen.add(id);
    expect(section, id).toMatch(/\b(?:Ship|Try)\b/);
    expect(section, id).toMatch(/\*\*Replaces:/);
    const links = [...section.matchAll(/\]\[([\w-]+)\]/g)].map(m => m[1]);
    for (const link of links) expect(decisions).toContain(`[${link}]: https://github.com/SaarShai/king-down-chess/`);
    if (!links.length) expect(section, id).toMatch(/\]\(https:\/\/github\.com\/SaarShai\/king-down-chess\/(?:commit|pull|blob)\//);
  }
});
