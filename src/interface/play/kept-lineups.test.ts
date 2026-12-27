import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../lib/math';
import { toFen } from '../../rules/setup';
import { keptLineups, LINEUPS_KEY, readLineups, startingLineup, writeLineups } from './kept-lineups';
import { openLineups } from './lineup-editor';
import { createDraft, onlinePanelOptions, withLineup, type Choices } from './new-game';
import { lineupSettings } from './lineup-settings';
import { SET_LINEUPS, type BotLineup } from './lineups';

const choices: Choices = { setup: 'pieces', sideChoice: 'light', level: 'casual' };
const swap: BotLineup = { base: SET_LINEUPS[0].order, order: 'RQNAKBBS' };
const random: BotLineup = { base: 'AGKBBNNL', order: 'AGKBBNNL', fromRandom: true };
const edit = () => openLineups({ draft: createDraft(choices, mulberry32(3)), friend: false }, false, mulberry32(9))!;
let raw: string | null;
const store = { getItem: (key: string) => key === LINEUPS_KEY ? raw : null, setItem: (key: string, value: string) => { expect(key).toBe(LINEUPS_KEY); raw = value; } };
beforeEach(() => {
  raw = null;
  vi.stubGlobal('location', { search: '?bar=sword' });
  vi.stubGlobal('localStorage', store);
  vi.stubGlobal('navigator', {});
});
afterEach(() => vi.unstubAllGlobals());

it('offers Save only after a real edit or Shuffle and toggles without changing the position', async () => {
  const editor = edit();
  expect(editor.candidate).toBeUndefined();
  editor.step(1);
  expect(editor.candidate).toBeUndefined();
  expect(editor.swap(0, 5)).toBeTruthy();
  expect(editor.candidate).toBeUndefined();
  editor.swap(0, 1);
  const draft = editor.draft;
  expect(editor.candidate).toEqual(swap);
  expect(await editor.toggle()).toBe('');
  expect(editor.name).toBe('Your lineup');
  expect(editor.saved).toBe(true);
  await editor.toggle();
  expect(editor.name).toBe('Your lineup');
  expect(editor.draft).toBe(draft);
  editor.random();
  expect(editor.candidate?.order).toBe(editor.draft.back);
  await editor.toggle();
  expect(keptLineups().rows[0].choice.order).toBe(editor.draft.back);
});

it('uses the same arrows and army for both sides, even for an unedited Shuffle', () => {
  for (const choice of [swap, random]) writeLineups(store, { kind: 'save', choice });
  const editor = edit();
  for (const { order } of [swap, random, ...SET_LINEUPS, swap]) {
    editor.step(1);
    const ranks = toFen(editor.draft.game.pos).split(' ')[0].split('/');
    expect([ranks[0], ranks[7]]).toEqual([order.toLowerCase(), order]);
    expect(onlinePanelOptions(editor.draft.options)).not.toHaveProperty('lineup');
  }
  editor.step(-1);
  expect(editor.name).toBe('Maester');
  expect(openLineups({ draft: editor.draft, friend: true }, false)).toBeUndefined();
});

it('drops unplayable, duplicate and set rows on read and ignores a lost default', () => {
  const rows = [swap, swap, { ...swap, order: 'RQNAKBLS' }, { ...random, order: 'AGBBKNNL' },
    { ...random, order: 'AGKBNBNL' }, { ...random, base: 'XGKBBNNL' }, { base: swap.base, order: swap.base }];
  for (const choice of rows.slice(1)) {
    expect(readLineups(JSON.stringify({ start: 'gone', rows: [{ slot: 1, choice: swap }, { slot: 2, choice }] })))
      .toEqual({ rows: [{ slot: 1, choice: swap }], start: undefined });
  }
  expect(readLineups('{').rows).toEqual([]);
});

it('merges stale saves and restores a removed default without displacing a newer choice', () => {
  for (const choice of [swap, random, swap]) writeLineups(store, { kind: 'save', choice });
  const [first, second] = keptLineups().rows;
  writeLineups(store, { kind: 'start', order: swap.order });
  writeLineups(store, { kind: 'remove', order: swap.order });
  expect(keptLineups()).toEqual({ rows: [second], start: undefined });
  writeLineups(store, { kind: 'start', order: random.order });
  writeLineups(store, { kind: 'save', choice: swap, restore: first, wasStart: true });
  expect(keptLineups()).toEqual({ rows: [first, second], start: random.order });
});

it('never promises a save when storage is full or inaccessible', async () => {
  const editor = edit();
  editor.random();
  vi.stubGlobal('localStorage', { ...store, setItem: () => { throw Error(); } });
  expect(await editor.toggle()).toBeTruthy();
  expect(editor.saved).toBe(false);
  vi.stubGlobal('localStorage', { getItem: () => { throw Error(); } });
  expect(keptLineups().rows).toEqual([]);
  editor.step(1);
  expect(editor.name).toBe('First match');
});

it('preserves all four slots when full and fills a gap without renaming the neighbours', async () => {
  const editor = edit();
  for (let i = 0; i < 4; i++) {
    editor.random();
    expect(await editor.toggle()).toBe('');
  }
  const before = keptLineups().rows;
  editor.random();
  expect(await editor.toggle()).toBe('Lineups full');
  expect(keptLineups().rows).toEqual(before);
  writeLineups(store, { kind: 'remove', order: before[1].choice.order });
  expect(await editor.toggle()).toBe('');
  expect(keptLineups().rows).toEqual([before[0], { slot: 2, choice: editor.candidate }, before[2], before[3]]);
});

it('checks the original army on load and on every swap, including a changed or stale start', () => {
  const editor = edit();
  editor.step(1);
  expect(withLineup(editor.draft, { ...random, order: 'AGKBBNLN' }, mulberry32(6))).toBe(editor.draft);
  expect(withLineup(editor.draft, random, mulberry32(6))).toBe(editor.draft);
  expect(writeLineups(store, { kind: 'save', choice: { ...swap, order: 'RQNAKBLS' } })).toBeTruthy();
  writeLineups(store, { kind: 'save', choice: random });
  writeLineups(store, { kind: 'start', order: random.order });
  expect(startingLineup()).toEqual(random);
  raw = JSON.stringify({ rows: [{ slot: 1, choice: { ...random, base: 'AGKBBNNS' } }], start: random.order });
  expect(startingLineup()).toBeUndefined();
  expect(writeLineups(store, { kind: 'start', order: random.order })).toBe('Lineup removed');
  editor.step(1);
  expect(editor.name).toBe('Twin Rooks');
});

it('offers a current choice in Settings and undoes a removal in the same slot with its start intact', async () => {
  const changed = vi.fn();
  let resolve: (message: string) => void;
  const view = lineupSettings(swap, changed, message => resolve(message));
  const press = (action: { press(): void }) => new Promise<string>(reply => { resolve = reply; action.press(); });
  expect(view().items[0].choose?.id).toBe('save');
  await press(view().items[0].choose!);
  expect(view().items[0].choose?.name).toContain('Rook, Queen, Knight, Archer, King, Bishop, Bishop, Beast');
  await press(view().items[0].choose!);
  expect(changed).toHaveBeenLastCalledWith(swap, true);
  const remove = view().items[0].remove!;
  await press(remove);
  const undo = view().items[0].remove!;
  expect(undo).toMatchObject({ id: remove.id, text: 'Undo' });
  expect(startingLineup()).toBeUndefined();
  await press(undo);
  expect(view().items[0]).toMatchObject({ title: 'Your lineup', order: swap.order, on: true });
  await press(view().last!);
  expect(startingLineup()).toBeUndefined();
  expect(view().items).toHaveLength(1);
});

it('keeps optional names local, bounded, and bound to the order through Undo and slot reuse', async () => {
  const editor = edit();
  editor.step(1);
  editor.swap(0, 1);
  await editor.toggle();
  const rename = (name: string) => writeLineups(store, { kind: 'rename', order: swap.order, name });
  expect(editor.name).toBe('Your lineup');
  writeLineups(store, { kind: 'save', choice: random });
  editor.refresh();
  expect(editor.name).toBe('Your lineup 1');
  rename('  Queen\u202eside   ');
  rename('  ');
  editor.refresh();
  expect(editor.name).toBe('Queenside');
  rename('1234567890123456789012345');
  const first = keptLineups().rows[0];
  expect(first.name).toBe('12345678901234567890');
  writeLineups(store, { kind: 'remove', order: swap.order });
  expect(rename('Old tab')).toBe('Lineup removed');
  writeLineups(store, { kind: 'save', choice: swap, restore: first });
  expect(keptLineups().rows[0]).toEqual(first);
  expect(onlinePanelOptions(editor.draft.options)).not.toHaveProperty('lineup');
});

it('loads either kind from the same list without changing the starting preference or trusting a stale row', () => {
  const editor = edit();
  writeLineups(store, { kind: 'save', choice: random });
  writeLineups(store, { kind: 'start', order: SET_LINEUPS[2].order });
  const list = lineupSettings(undefined, vi.fn(), vi.fn(), { order: editor.draft.back, load: order => editor.select(order) });
  const first = list().items[0].choose!;
  first.press();
  expect(editor.draft.back).toBe(random.order);
  list().presets[1].choose!.press();
  expect(editor.draft.back).toBe(SET_LINEUPS[1].order);
  writeLineups(store, { kind: 'remove', order: random.order });
  first.press();
  expect(editor.draft.back).toBe(SET_LINEUPS[1].order);
  expect(startingLineup()?.order).toBe(SET_LINEUPS[2].order);
});
