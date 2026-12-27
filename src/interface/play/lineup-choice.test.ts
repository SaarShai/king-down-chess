import { beside, SHORT } from '../../render/lands/lineup';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FIRST_DEAL } from '../../first-deal';
import { mulberry32 } from '../../lib/math';
import { toFen } from '../../rules/setup';
import { markRetry, savedGame } from '../../screen/save';
import { crownWaits } from './crowns/result';
import { lineupChoice } from './lineup-choice';
import { openLineups } from './lineup-editor';
import { at, match, plan, waves, type Kind } from './lineup-way';
import { orderError, SET_LINEUPS } from './lineups';
import { createDraft, DEFAULT_OPTIONS, firstArmy, mvpOptions, onlinePanelOptions, readOptions, type Choices, type NewGameDraft } from './new-game';

const choices: Choices = { setup: 'pieces', level: 'casual', sideChoice: 'light' };
const at_ = (search: string) => vi.stubGlobal('location', { search });
beforeEach(() => { at_('?bar=sword'); }); afterEach(() => { vi.unstubAllGlobals(); });
const both = (draft: NewGameDraft, row: string) => { const ranks = toFen(draft.game.pos).split(' ')[0].split('/'); expect([ranks[0], ranks[7], draft.back]).toEqual([row.toLowerCase(), row, row]); };
const edit = (draft: NewGameDraft) => openLineups({ draft, friend: false }, false, mulberry32(9))!;

it('keeps a first-turn retry out of Shuffle even when the picker gets no move list', () => {
  const draft = createDraft({ ...choices, setup: 'powers' }, mulberry32(20), 'AGKBBNNL');
  expect(edit(draft)).toBeDefined();
  markRetry(draft.game.history);
  const restored = savedGame({ back: draft.back, fen: '', rules: draft.rules, moves: [], white: 'human', black: 'ai', retry: true });
  for (const game of [draft.game, restored]) {
    expect(crownWaits(game, 1)).toBe(false);
    expect(edit({ ...draft, game })).toBeUndefined();
  }
});

it('goes through the tested lineups both ways, and Random stands outside them', () => {
  const editor = edit(createDraft(choices, mulberry32(125))); expect(editor.name).toBe('Random');
  for (const { name, order } of SET_LINEUPS) { editor.step(1); expect(editor.name).toBe(name); both(editor.draft, order); expect(orderError(order, order)).toBeNull(); }
  editor.step(1); expect(editor.name).toBe('First match'); editor.step(-1); expect(editor.name).toBe('Maester');
});
it('deals a legal row with every Shuffle, the same for both', () => {
  const editor = edit(createDraft(choices, mulberry32(3))), seen = new Set<string>();
  for (let i = 0; i < 60; i++) { editor.random(); const { back } = editor.draft; both(editor.draft, back); expect(orderError(back, back)).toBeNull(); expect(back.match(/G/g)?.length ?? 0).toBeLessThan(2); expect(back.match(/S/g)?.length ?? 0).toBeLessThan(2); seen.add(back); }
  expect(seen.size).toBeGreaterThan(55);
});
it('changes the places of two pieces only when the row stays legal', () => {
  const editor = edit(createDraft(choices, mulberry32(1))); editor.step(1);
  expect(editor.swap(0, 5)).toBe('Bishops must stand on opposite colours.'); both(editor.draft, FIRST_DEAL);
  expect(editor.swap(0, 1)).toBeNull(); both(editor.draft, 'RQNAKBBS'); expect(editor.name).toBe('Your lineup');
  editor.step(1); expect(editor.swap(3, 0)).toBe('The guard must stand next to the king.'); both(editor.draft, 'BQRGKRNL');
});
it('keeps your lineup for the next match, and never sends it to a friend', () => {
  const editor = edit(createDraft(choices, mulberry32(1))); editor.step(1); editor.step(1); editor.swap(1, 6);
  const options = mvpOptions(readOptions(JSON.parse(JSON.stringify(editor.draft.options))), false);
  both(createDraft({ ...choices, options }), 'BNRGKRQL'); expect(onlinePanelOptions(options)).not.toHaveProperty('lineup');
  both(firstArmy(createDraft({ ...choices, options }), true), FIRST_DEAL);
});
it('stands only with the trial of the sword, and not in the first full match', () => {
  const nothing = () => {}, taught = firstArmy(createDraft(choices, mulberry32(4)), true);
  expect(lineupChoice(taught, nothing)).toBeUndefined();
  at_(''); expect(lineupChoice(createDraft(choices, mulberry32(4), 'BQRGKRNL'), nothing)).toBeUndefined();
});
it('uses the same random draws with and without the sword, and keeps a Queen-free swap', () => {
  const draw = () => Array.from({ length: 40 }, (_, i) => createDraft(choices, mulberry32(i)).back);
  at_(''); const rows = draw();
  at_('?bar=sword'); expect(draw()).toEqual(rows);
  expect(rows.some(row => !row.includes('Q'))).toBe(true);
  const lineup = { base: 'AGKBBNNL', order: 'AGKBBNLN', fromRandom: true };
  expect(readOptions({ ...DEFAULT_OPTIONS, lineup }).lineup).toEqual(lineup);
  expect(createDraft({ ...choices, options: DEFAULT_OPTIONS }).options.lineup).toBeUndefined();
});

const rows = ['QRLNBKGR', 'BQRGKRNL', ...SET_LINEUPS.map(set => set.order)];
it('makes each new row in two waves of pairs', () => {
  for (const from of rows) for (const to of rows) {
    const way = match(from, to), [a, b] = waves(way); expect([...way].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const wave of [a, b]) wave.forEach((j, i) => expect(wave[j]).toBe(i));
    expect(way.map((_, i) => b[a[i]])).toEqual(way);
  }
});
it.each<Kind>(['shuffle', 'step', 'swap'])('brings every piece to its place, one at a time in each place (%s)', kind => {
  const random = mulberry32(8);
  for (const from of rows) for (const to of rows) {
    const ways = plan(from, to, kind, random), end = Math.max(0, ...ways.flatMap(way => way.legs.map(leg => leg.end)));
    expect(ways.map(way => way.file).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const row = (ms: number) => { const line = Array<string>(8).fill('-'); for (const way of ways) { const now = at(way, ms); line[Math.round(now.file)] = now.piece; } return line.join(''); };
    expect(row(-1)).toBe(from); expect(row(end + 100)).toBe(to);
    for (const way of ways) for (const [i, leg] of way.legs.entries()) { if (i) { expect(leg.from).toBe(way.legs[i - 1].to); expect(leg.start).toBeGreaterThanOrEqual(way.legs[i - 1].end); } }
    if (kind === 'shuffle') { expect(end).toBeGreaterThan(900); expect(end).toBeLessThan(1350); }
  }
});

it('on every paper a finger can press the three buttons, and none lies on another', () => {
  // 66 dots are 44 pixels on a phone; the paper beside the name of the King opposite hangs only in a window.
  for (const [form, least] of [[SHORT, 66], [beside(false), 44], [beside(true), 44]] as const) {
    const { back, next, shuffle, name } = form.places;
    for (const [, , w, h] of [back, next, shuffle, name]) { expect(w).toBeGreaterThanOrEqual(least); expect(h).toBeGreaterThanOrEqual(least); }
    const boxes = [back, next, shuffle, name]; for (const [i, [x, y, w, h]] of boxes.entries()) for (const [a, b, c, d] of boxes.slice(i + 1)) expect(x < a + c && a < x + w && y < b + d && b < y + h).toBe(false);
  }
});
