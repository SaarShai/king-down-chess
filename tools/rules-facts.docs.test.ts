import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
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
    'Random army pool': CANON.pool,
    'New piece types': pieces.map(p => p.ui.label).join(', '),
    'Require two different new types when available': `Play: ${yes(SURFACES.play.twoNewTypes)}; Match: ${yes(SURFACES.match.twoNewTypes)}`,
    'Guard starts next to its king': yes(DEFAULT_RULES.guardNextToKing),
    'Bishops start on opposite colours': yes(DEFAULT_RULES.bishopsOppositeColours),
    'Kings and powers': KINGS_LIST.map(k => `${k.label}: ${names(POWERS_LIST, k.powers).join(' / ')}`).join('; '),
    'Powers allowed with cards': names(POWERS_LIST, ALWAYS_ON_POWERS).join(', '),
    'Cards in each shared deal': String(CANON.handSize),
    'Default deck': names(CARDS_LIST, FAIR_BAND).join(', '),
    'Full deck in catalogue order': names(CARDS_LIST, RELEASED_DEAL).join(', '),
  });
});
