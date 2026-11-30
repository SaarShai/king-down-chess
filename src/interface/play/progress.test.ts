import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { countGame, folded, loadProgress, markTried, NO_PROGRESS, noteSetup, PROGRESS_KEY, readProgress, showNudge } from './progress';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
const source = (name: string) => readFileSync(`src/interface/play/${name}`, 'utf8');

it('New Game: Powers and Cards start in "More", then come out after 1 and 2 finished games', () => {
  const store = memory();
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual(['powers', 'cards']);
  countGame(store);
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual(['cards']);
  countGame(store);
  // Nothing stays inside: "More" goes.
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual([]);
  expect(JSON.parse(store.m.get(PROGRESS_KEY)!)).toEqual({ games: 2, powers: false, cards: false, tried: false });
});
it('a feature that the player turns on comes out of "More" at once, and stays out', () => {
  const store = memory();
  expect(folded(NO_PROGRESS, 'powers')).toEqual(['cards']);
  expect(folded(NO_PROGRESS, 'cards')).toEqual(['powers']);
  expect(folded(NO_PROGRESS, 'both')).toEqual([]);
  noteSetup('pieces', store);
  expect(store.m.size).toBe(0);
  noteSetup('powers', store);
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual(['cards']);
  noteSetup('cards', store);
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual([]);
});
it('QA reads visit 1, after 1 game and after 2 games from the URL, and the URL writes nothing', () => {
  const store = memory();
  countGame(store); countGame(store); countGame(store); noteSetup('both', store);
  expect(folded(loadProgress(store, '?games=0'), 'pieces')).toEqual(['powers', 'cards']);
  expect(folded(loadProgress(store, '?games=1'), 'pieces')).toEqual(['cards']);
  expect(folded(loadProgress(store, '?games=2'), 'pieces')).toEqual([]);
  expect(loadProgress(store, '?tried=1').tried).toBe(true);
  expect(loadProgress(store, '?games=x').games).toBe(3);
  expect(JSON.parse(store.m.get(PROGRESS_KEY)!)).toEqual({ games: 3, powers: true, cards: true, tried: false });
});
it('a bad stored value reads as no progress', () => {
  expect(readProgress(null)).toEqual(NO_PROGRESS);
  expect(readProgress({ games: -4, powers: 'yes', tried: 1 })).toEqual(NO_PROGRESS);
  expect(readProgress({ games: 2.7 }).games).toBe(2);
  const store = memory(); store.setItem(PROGRESS_KEY, '{oops');
  expect(loadProgress(store, '')).toEqual(NO_PROGRESS);
});
it('"Try Powers + Cards" shows for the first 5 finished games without both, and never again after one press', () => {
  const store = memory(), seen: boolean[] = [];
  for (let game = 1; game <= 7; game++) { countGame(store); seen.push(showNudge(loadProgress(store, ''), 'pieces')); }
  expect(seen).toEqual([true, true, true, true, true, false, false]);
  // A game that had both has no offer; a game with one of them still has it.
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'both')).toBe(false);
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'powers')).toBe(true);
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'cards')).toBe(true);
  const fresh = memory(); countGame(fresh);
  expect(showNudge(loadProgress(fresh, ''), 'pieces')).toBe(true);
  markTried(fresh);
  for (let game = 2; game <= 5; game++) { countGame(fresh); expect(showNudge(loadProgress(fresh, ''), 'pieces')).toBe(false); }
});
it('the result card puts the offer beside Rematch and ends it on the press; each game end counts once', () => {
  const main = source('main.ts');
  expect(main).toContain('actions.append(rematch, ...tryAll(), review, share, resultNewGame()');
  expect(main).toMatch(/onPress: \(\) => \{\n\s*markTried\(\);/);
  // Solo checkmate or draw, solo resignation, a live online end. A reload of a finished card does not count.
  expect(main.match(/countGame\(\)/g)).toHaveLength(3);
  expect(source('reading-b.css')).toContain(".play-game .play-result-actions:has(> .play-result-try) > .kd-button[data-kind='main'] { grid-column: span 2;");
});
it('New Game has no side choice: the player plays Light, and "More" holds what progress folds', () => {
  const setup = source('setup-table.ts');
  expect(setup).not.toContain('homeText.side');
  expect(setup).not.toContain('sideText');
  expect(setup).toContain("if (draft.player || draft.sideChoice !== 'light') draft = changeDraft(draft, { sideChoice: 'light' });");
  expect(setup).toContain('const fold = custom ? [] : folded(loadProgress(), draft.setup);');
  expect(setup).toContain("toggle.setAttribute('aria-expanded', 'false');");
  expect(source('main.ts')).toContain("let sideChoice: SideChoice = 'light'");
});
