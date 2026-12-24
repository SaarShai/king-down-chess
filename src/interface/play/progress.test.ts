import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { FIRST_DEAL } from '../../first-deal';
import { countGame, folded, loadProgress, markTried, newArmyIsNews, NO_PROGRESS, notePlayed, noteSetup, PROGRESS_KEY, readProgress, resultOffer, showNudge } from './progress';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
const source = (name: string) => readFileSync(`src/interface/play/${name}`, 'utf8');

it('New Game: Powers and Cards start in "More", then come out after 1 and 2 finished games', () => {
  const store = memory();
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual(['powers', 'cards']);
  countGame('pieces', store);
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual(['cards']);
  countGame('pieces', store);
  // Nothing stays inside: "More" goes.
  expect(folded(loadProgress(store, ''), 'pieces')).toEqual([]);
  expect(JSON.parse(store.m.get(PROGRESS_KEY)!)).toEqual({ games: 2, powers: false, cards: false, tried: false, hasPlayedPowersOrCards: false });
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
  countGame('pieces', store); countGame('pieces', store); countGame('pieces', store); noteSetup('both', store);
  expect(folded(loadProgress(store, '?games=0'), 'pieces')).toEqual(['powers', 'cards']);
  expect(folded(loadProgress(store, '?games=1'), 'pieces')).toEqual(['cards']);
  expect(folded(loadProgress(store, '?games=2'), 'pieces')).toEqual([]);
  expect(loadProgress(store, '?tried=1').tried).toBe(true);
  expect(loadProgress(store, '?games=x').games).toBe(3);
  expect(JSON.parse(store.m.get(PROGRESS_KEY)!)).toEqual({ games: 3, powers: true, cards: true, tried: false, hasPlayedPowersOrCards: false });
});
it('a bad stored value reads as no progress', () => {
  expect(readProgress(null)).toEqual(NO_PROGRESS);
  expect(readProgress({ games: -4, powers: 'yes', tried: 1 })).toEqual(NO_PROGRESS);
  expect(readProgress({ games: 2.7 }).games).toBe(2);
  const store = memory(); store.setItem(PROGRESS_KEY, '{oops');
  expect(loadProgress(store, '')).toEqual(NO_PROGRESS);
});
it('"Try Powers + Cards" shows for the first 5 finished games without Powers or Cards, and never again after one press', () => {
  const store = memory(), seen: boolean[] = [];
  for (let game = 1; game <= 7; game++) { countGame('pieces', store); seen.push(showNudge(loadProgress(store, ''), 'pieces')); }
  expect(seen).toEqual([true, true, true, true, true, false, false]);
  // A game that had Powers or Cards has no offer.
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'both')).toBe(false);
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'powers')).toBe(false);
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'cards')).toBe(false);
  const fresh = memory(); countGame('pieces', fresh);
  expect(showNudge(loadProgress(fresh, ''), 'pieces')).toBe(true);
  markTried(fresh);
  for (let game = 2; game <= 5; game++) { countGame('pieces', fresh); expect(showNudge(loadProgress(fresh, ''), 'pieces')).toBe(false); }
});
it('a game with Powers or Cards ends the offer at its start or its end; a toggle on New Game does not', () => {
  const toggled = memory(); noteSetup('both', toggled); countGame('pieces', toggled);
  expect(showNudge(loadProgress(toggled, ''), 'pieces')).toBe(true);
  const started = memory(); notePlayed('pieces', started);
  expect(started.m.size).toBe(0);
  notePlayed('cards', started); countGame('pieces', started);
  expect(loadProgress(started, '').hasPlayedPowersOrCards).toBe(true);
  expect(showNudge(loadProgress(started, ''), 'pieces')).toBe(false);
  // A saved game with Powers that the player resumes and finishes.
  const resumed = memory(); countGame('powers', resumed); countGame('pieces', resumed);
  expect(showNudge(loadProgress(resumed, ''), 'pieces')).toBe(false);
  // QA: ?games=N shows the offer again on this page only.
  expect(showNudge(loadProgress(resumed, '?games=2'), 'pieces')).toBe(true);
  expect(loadProgress(resumed, '').hasPlayedPowersOrCards).toBe(true);
});
it('a loss offers the next puzzle until the first act of Learn is solved; a win or a draw offers powers and cards', () => {
  const fresh = loadProgress(memory(), ''), open = vi.fn(() => true);
  expect(resultOffer(fresh, 'pieces', true, open)).toBe('puzzle');
  expect(resultOffer(fresh, 'pieces', true, () => false)).toBe('powers');
  open.mockClear();
  expect(resultOffer(fresh, 'pieces', false, open)).toBe('powers');
  // No offer at all once the player knows Powers or Cards, and the campaign is then not read.
  expect(resultOffer({ ...fresh, tried: true }, 'pieces', true, open)).toBeUndefined();
  expect(resultOffer(fresh, 'both', true, open)).toBeUndefined();
  expect(open).not.toHaveBeenCalled();
});
it('the result card puts the offer beside Rematch and ends it on the press; each game end counts once', () => {
  const main = source('main.ts');
  // A Daily Puzzle or Gauntlet card keeps only Home: its own screens come next.
  expect(main).toContain("actions.append(...gauntletActive ? [] : [rematch, ...offers], button('Home'");
  expect(main).not.toContain("'See the game'");
  expect(main).toContain('const offers = !fight ? resultOffers(lost) :');
  expect(main).toContain("shareFor.set(card, pictureButton(summary, player, game.rules.kings, announce, body, refit, fight && won ? 'Send' : undefined));");
  expect(main).toContain('if (summary) shareFor.set(block, pictureButton(summary, state.view.seat, game.rules.kings, announce, body, refit));');
  expect(main).toContain('if (share) actions.append(share());');
  expect(main).toContain("if (result.querySelector('.play-result-try'))");
  expect(main).toMatch(/notePlayed\(setup\);/);
  expect(main).toMatch(/onPress: \(\) => \{\n\s*markTried\(\);/);
  // Solo checkmate or draw, solo resignation, a live online end. A reload of a finished card does not count, nor a puzzle or Gauntlet battle.
  expect(main.match(/countGame\(gameType\(game\.rules\)\)/g)).toHaveLength(3);
  expect(source('reading-b.css')).toContain('.play-game .play-result .play-result-solo { grid-template-columns: repeat(2, minmax(0, 1fr));');
});
it('New Game starts the player as Light and reveals folded features on request', () => {
  const setup = source('setup-table.ts');
  expect(setup).not.toContain('homeText.side');
  expect(setup).not.toContain('sideText');
  expect(setup).toContain("if (draft.player || draft.sideChoice !== 'light') draft = changeDraft(draft, { sideChoice: 'light' });");
  expect(setup).toContain('const inMore = custom || unfolded || !friend ? [] : folded(loadProgress(), draft.setup);');
  expect(setup).toContain("toggle.setAttribute('aria-expanded', 'false');");
  expect(source('main.ts')).toContain("let sideChoice: SideChoice = 'light'");
});

it('says once that the army is new: on the first drawn army, not on the taught one, a set position or an own arrangement', async () => {
  const kept = new Map<string, string>(), store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
  const drawn = { back: 'RNBQKBNR', options: {} };
  expect(newArmyIsNews({ ...drawn, back: FIRST_DEAL }, store)).toBe(false);
  expect(newArmyIsNews({ ...drawn, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' }, store)).toBe(false);
  expect(newArmyIsNews({ ...drawn, options: { arrangement: 'manual' } }, store)).toBe(false);
  expect(kept.size).toBe(0);
  expect(newArmyIsNews(drawn, store)).toBe(true);
  expect(newArmyIsNews(drawn, store)).toBe(false);
  // After a reload the stored mark answers. A browser that keeps nothing says it once for each visit.
  vi.resetModules();
  const later = await import('./progress');
  expect(later.newArmyIsNews(drawn, store)).toBe(false);
  vi.resetModules();
  const blocked = await import('./progress'), none = { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } };
  expect(blocked.newArmyIsNews(drawn, none)).toBe(true);
  expect(blocked.newArmyIsNews(drawn, none)).toBe(false);
});
