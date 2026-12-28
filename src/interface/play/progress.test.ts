import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { FIRST_DEAL } from '../../first-deal';
import type { Rules } from '../../rules/rules';
import { markRetry } from './saved';
import { countGame, countOffer, loadProgress, metPowers, newArmyIsNews, NO_PROGRESS, notePlayed, noteSecondTry, noteSetup, offeredLevel, PROGRESS_KEY, readProgress, resultOffer, secondTry, showNudge, type Progress } from './progress';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
const source = (name: string) => readFileSync(`src/interface/play/${name}`, 'utf8');

it('a finished game counts; a Powers or Cards that the player turns on is remembered', () => {
  const store = memory();
  countGame('pieces', store); countGame('pieces', store);
  expect(JSON.parse(store.m.get(PROGRESS_KEY)!)).toEqual({ games: 2, powers: false, cards: false, tried: false, hasPlayedPowersOrCards: false });
  const setup = memory(); noteSetup('pieces', setup);
  expect(setup.m.size).toBe(0);
  noteSetup('powers', setup); expect(loadProgress(setup, '')).toMatchObject({ powers: true, cards: false });
  noteSetup('cards', setup); expect(loadProgress(setup, '')).toMatchObject({ powers: true, cards: true });
});
it('QA reads visit 1, after 1 game and after 2 games from the URL, and the URL writes nothing', () => {
  const store = memory();
  countGame('pieces', store); countGame('pieces', store); countGame('pieces', store); noteSetup('both', store);
  expect(loadProgress(store, '?games=0')).toMatchObject({ games: 0, powers: false, cards: false });
  expect(loadProgress(store, '?games=1')).toMatchObject({ games: 1, powers: false, cards: false });
  expect(loadProgress(store, '?games=2')).toMatchObject({ games: 2, powers: false, cards: false });
  expect(loadProgress(store, '?tried=1').tried).toBe(true);
  expect(loadProgress(store, '?games=x').games).toBe(3);
  expect(JSON.parse(store.m.get(PROGRESS_KEY)!)).toEqual({ games: 3, powers: true, cards: true, tried: false, hasPlayedPowersOrCards: false });
});
it('knows one more try from a turn by the moves before it, until the next match starts', () => {
  const store = memory(), row = (...moves: string[]) => moves.map(lan => ({ lan }));
  expect(secondTry(row('e2-e4'), store)).toBe(false);
  noteSecondTry(['e2-e4', 'e7-e5'], store);
  expect(secondTry(row('e2-e4', 'e7-e5', 'd2-d4'), store)).toBe(true);
  expect(secondTry(row('e2-e4', 'e7-e5'), store)).toBe(true);
  expect(secondTry(row('e2-e4', 'e7-e6', 'd2-d4'), store)).toBe(false);
  expect(secondTry(row('e2-e4'), store)).toBe(false);
  noteSecondTry(undefined, store);
  expect(secondTry(row('e2-e4', 'e7-e5', 'd2-d4'), store)).toBe(false);
});
it('a bad stored value reads as no progress', () => {
  expect(readProgress(null)).toEqual(NO_PROGRESS);
  expect(readProgress({ games: -4, powers: 'yes', tried: 1 })).toEqual(NO_PROGRESS);
  expect(readProgress({ games: 2.7 }).games).toBe(2);
  const store = memory(); store.setItem(PROGRESS_KEY, '{oops');
  expect(loadProgress(store, '')).toEqual(NO_PROGRESS);
});
it('"Try king powers" shows for the first 5 finished games without Powers or Cards', () => {
  const store = memory(), seen: boolean[] = [];
  for (let game = 1; game <= 7; game++) { countGame('pieces', store); seen.push(showNudge(loadProgress(store, ''), 'pieces')); }
  expect(seen).toEqual([true, true, true, true, true, false, false]);
  // A game that had Powers or Cards has no offer of powers.
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'both')).toBe(false);
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'powers')).toBe(false);
  expect(showNudge({ ...NO_PROGRESS, games: 1 }, 'cards')).toBe(false);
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
it('the first losses offer the next puzzle until the first act of Learn is solved; then every result offers king powers', () => {
  const fresh = loadProgress(memory(), ''), open = vi.fn(() => true);
  expect(resultOffer(fresh, 'pieces', true, open)).toBe('puzzle');
  expect(resultOffer(fresh, 'pieces', true, () => false)).toBe('powers');
  // A player who only loses meets king powers too, before the offer goes.
  expect([1, 2, 3, 4, 5, 6].map(games => resultOffer({ ...fresh, games }, 'pieces', true, open))).toEqual(['puzzle', 'puzzle', 'puzzle', 'powers', 'powers', undefined]);
  open.mockClear();
  expect(resultOffer(fresh, 'pieces', false, open)).toBe('powers');
  // No offer at all once the player knows Powers or Cards, and the campaign is then not read.
  expect(resultOffer({ ...fresh, tried: true }, 'pieces', true, open)).toBeUndefined();
  expect(resultOffer(fresh, 'both', true, open)).toBeUndefined();
  expect(resultOffer(fresh, 'cards', false, open)).toBeUndefined();
  expect(open).not.toHaveBeenCalled();
});
/** One match, with the marks that main.ts writes at its start and its end. */
function play(store: ReturnType<typeof memory>, setup: 'pieces' | 'powers' | 'both', finished = true) {
  noteSetup(setup, store); notePlayed(setup, store);
  if (finished) countGame(setup, store);
}
const offerAfter = (store: ReturnType<typeof memory>, setup: 'pieces' | 'powers' | 'both', lost = false) => resultOffer(loadProgress(store, ''), setup, lost, () => true);
it('the results offer one new thing at a time: king powers, then cards, then nothing', () => {
  const store = memory();
  play(store, 'pieces');
  expect(offerAfter(store, 'pieces')).toBe('powers');
  // The powers match starts and is left. It has met powers, and the finished one with powers offers cards.
  play(store, 'powers', false);
  expect(offerAfter(store, 'pieces')).toBeUndefined();
  play(store, 'powers');
  expect(offerAfter(store, 'powers')).toBe('cards');
  expect(offerAfter(store, 'powers', true)).toBe('cards'); // Also after a loss, before a puzzle.
  // The start of a match with cards ends the offer. The press alone writes nothing, so a reload in the exercise keeps it.
  play(store, 'both', false);
  expect(offerAfter(store, 'powers')).toBeUndefined();
  play(store, 'both');
  expect(offerAfter(store, 'both')).toBeUndefined();
  expect(offerAfter(store, 'pieces')).toBeUndefined();
});
it('the offer of cards stays for 10 finished games, also when king powers came at the last chance', () => {
  const store = memory(), offers: unknown[] = [];
  for (let game = 1; game <= 5; game++) play(store, 'pieces');
  expect(offerAfter(store, 'pieces')).toBe('powers');
  for (let game = 6; game <= 11; game++) { play(store, 'powers'); offers.push(offerAfter(store, 'powers')); }
  expect(offers).toEqual(['cards', 'cards', 'cards', 'cards', 'cards', undefined]);
});
/** A finished Bot game and the offer on its card. */
function card(store: ReturnType<typeof memory>, won: boolean, setup: 'pieces' | 'powers' | 'both' = 'pieces', level: 'casual' | 'clever' | 'club' = 'casual') {
  play(store, setup); countOffer(level, won, setup, store);
  return offeredLevel(level, store) ?? resultOffer(loadProgress(store, ''), setup, !won, () => false, metPowers(store));
}
it('two wins in a row offer the next Bot level, in turns with king powers; three cards without a tap give it ten games of rest', () => {
  const store = memory();
  expect(card(store, true)).toBe('powers');
  expect(card(store, true)).toBe('clever');
  expect(offeredLevel('casual', store)).toBe('clever'); // Also after a reload.
  expect([card(store, true), card(store, true), card(store, true), card(store, true)]).toEqual(['powers', 'clever', 'powers', 'clever']);
  expect(Array.from({ length: 10 }, () => card(store, true)).filter(offer => offer === 'clever')).toEqual([]);
  // King powers came back in these games, so the next level waits for its turn.
  expect([card(store, true), card(store, true)]).toContain('clever');
});
it('a card without offers (the page of a crown) counts the win and uses up no offer', () => {
  const store = memory(), hidden = () => { play(store, 'powers'); countOffer('casual', true, 'powers', store, true); };
  for (let i = 0; i < 6; i++) hidden();
  expect(offeredLevel('casual', store)).toBeUndefined();
  // The next ordinary cards show the stronger Bot: he did not rest after three pages that nobody saw him on.
  expect([card(store, true, 'powers'), card(store, true, 'powers')]).toContain('clever');
});
it('a loss or a draw starts the count again, each level has its own count, and the strongest Bot has no next level', () => {
  const store = memory();
  expect([card(store, true), card(store, false), card(store, true), card(store, true)]).toEqual(['powers', 'powers', 'powers', 'clever']);
  expect([card(store, true, 'pieces', 'clever'), card(store, true, 'pieces', 'clever')]).toEqual(['powers', 'club']);
  expect(offeredLevel('casual', store)).toBeUndefined();
  for (let game = 0; game < 4; game++) expect(card(store, true, 'both', 'club')).toBeUndefined();
  const none = { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } };
  expect(() => countOffer('casual', true, 'pieces', none)).not.toThrow();
  expect(offeredLevel('casual', none)).toBeUndefined();
  store.setItem('kingdown.offers', '{"level":"casual","wins":"9","last":7}');
  expect(offeredLevel('casual', store)).toBeUndefined();
});
it('the first card after a match with king powers offers cards, also for a player on a winning run', () => {
  const store = memory();
  for (let game = 1; game <= 3; game++) card(store, true);
  expect([card(store, true, 'powers'), card(store, true, 'powers')]).toEqual(['cards', 'clever']);
});
it('"Try king powers" rests after five games and comes back; cards follow one match later, however late that is', () => {
  const store = memory(), games = (count: number, setup: 'pieces' | 'powers' = 'pieces') => Array.from({ length: count }, () => card(store, false, setup));
  expect(games(5)).toEqual(Array(5).fill('powers'));
  expect(games(10)).toEqual(Array(10).fill(undefined));
  expect(games(4)).toEqual(['powers', 'powers', 'powers', undefined]);
  expect(games(4, 'powers')).toEqual(['cards', 'cards', 'cards', undefined]);
  expect(games(10, 'powers').at(-1)).toBe('cards');
});
it('a finished game with cards against a friend ends the offer of cards', () => {
  const store = memory();
  countGame('both', store); play(store, 'powers');
  expect(offerAfter(store, 'powers')).toBeUndefined();
});
it('no stored progress goes back a step, in this version or in the one before it', () => {
  // The rule of the version before: one offer of both, on a result without either.
  const before = (p: Progress) => !p.tried && !p.hasPlayedPowersOrCards && p.games <= 5;
  const now = (p: Partial<Progress>) => (['pieces', 'powers', 'both'] as const).map(setup => resultOffer(readProgress({ ...NO_PROGRESS, games: 2, ...p }), setup, false, () => true));
  // Written by the version before.
  expect(now({})).toEqual(['powers', 'cards', undefined]);
  expect(now({ tried: true })).toEqual([undefined, undefined, undefined]);
  expect(now({ tried: true, powers: true, cards: true, hasPlayedPowersOrCards: true })).toEqual([undefined, undefined, undefined]);
  expect(now({ powers: true, cards: true, hasPlayedPowersOrCards: true })).toEqual([undefined, undefined, undefined]);
  // King powers from New game, never cards: the next step only.
  expect(now({ powers: true, hasPlayedPowersOrCards: true })).toEqual([undefined, 'cards', undefined]);
  // Written by this version, read by the version before: the same five fields, and no offer comes back.
  const store = memory(); play(store, 'pieces');
  for (const setup of ['powers', 'both'] as const) {
    play(store, setup);
    const raw = JSON.parse(store.m.get(PROGRESS_KEY)!);
    expect(Object.keys(raw).sort()).toEqual(Object.keys(NO_PROGRESS).sort());
    expect(before(raw)).toBe(false);
  }
});
it('the first line calls powers new, then cards, each until the player has made a turn', async () => {
  const reload = async () => { vi.resetModules(); return import('./progress'); };
  const store = memory();
  let page = await reload();
  expect(page.matchNews('pieces', store)).toBeUndefined();
  expect(page.matchNews('powers', store)).toBe('powers');
  play(store, 'powers', false); // The match starts; the player leaves or reloads before the first move.
  page = await reload();
  expect(page.matchNews('powers', store)).toBe('powers');
  page.newsTold('powers', store);
  expect(page.matchNews('powers', store)).toBeUndefined();
  page = await reload();
  expect(page.matchNews('powers', store)).toBeUndefined();
  expect(page.matchNews('both', store)).toBe('cards');
  play(store, 'both', false); page = await reload();
  expect(page.matchNews('powers', store)).toBeUndefined();
  expect(page.matchNews('both', store)).toBe('cards');
  page.newsTold('cards', store); page = await reload();
  expect(page.matchNews('both', store)).toBeUndefined();
});
it('does not call the powers new in the first whole army after the second battle told them, also after a reload', async () => {
  const reload = async () => { vi.resetModules(); return import('./progress'); };
  const store = memory();
  let page = await reload();
  page.newsTold('powers', store); // The second battle; it never counts as a match with powers.
  expect(page.loadProgress(store, '')).toEqual(NO_PROGRESS);
  expect(page.matchNews('powers', store)).toBeUndefined();
  page = await reload();
  expect(page.matchNews('powers', store)).toBeUndefined();
  expect(page.matchNews('both', store)).toBe('cards');
  expect(page.powersMet(memory())).toBe(false);
  const other = memory(); page.newsTold('powers', other); expect(page.powersMet(other)).toBe(true);
  // Powers off, one match with pieces only, then "Try king powers": another power can stand there, so its words come, also in the same visit.
  play(other, 'pieces'); expect(page.matchNews('powers', other)).toBe('powers');
  play(other, 'powers', false); expect(page.powersMet(other)).toBe(false);
  page.newsTold('powers', other); expect(page.matchNews('powers', other)).toBeUndefined();
});
it('tells once that Death Touch is shorter, and only to a player who finished a match with the longer reach', async () => {
  vi.resetModules();
  const page = await import('./progress'), touch: Rules['kings'] = [{ king: 'Shadow', power: 'DeathTouch' }, null], none: Rules['kings'] = [{ king: 'Flame', power: 'Haste' }, null];
  const past = (kings: Rules['kings'], deathTouchReach: boolean) => { const store = memory(); store.m.set('kingdown.matches', JSON.stringify({ matches: [{ save: { rules: { kings, deathTouchReach } } }] })); return store; };
  const today = { kings: touch, deathTouchReach: false };
  expect(page.touchNews(today, memory()), 'a new player').toBeUndefined();
  expect(page.touchNews(today, past(none, true)), 'never met Death Touch').toBeUndefined();
  expect(page.touchNews(today, past(touch, false)), 'knows only the short reach').toBeUndefined();
  const store = past(touch, true);
  expect(page.touchNews({ kings: none, deathTouchReach: false }, store), 'a match without Death Touch').toBeUndefined();
  expect(page.touchNews({ kings: touch, deathTouchReach: true }, store), 'a match that keeps the longer reach').toBeUndefined();
  expect(page.touchNews(today, store)).toBe('touch');
  expect(page.touchNews(today, store), 'until the first turn').toBe('touch');
  page.newsTold('touch', store); expect(page.touchNews(today, store)).toBeUndefined();
  vi.resetModules(); expect((await import('./progress')).touchNews(today, store), 'after a reload').toBeUndefined();
  const broken = memory(); broken.m.set('kingdown.matches', '{'); vi.resetModules();
  expect((await import('./progress')).touchNews(today, broken)).toBeUndefined();
});
it('after a powers match that ended before the first turn, the next match says what it adds', async () => {
  vi.resetModules();
  const page = await import('./progress'), store = memory();
  expect(page.matchNews('powers', store)).toBe('powers');
  play(store, 'powers'); // Resigned at once: the player has not made a turn.
  expect(page.matchNews('powers', store)).toBe('powers');
  expect(page.matchNews('both', store)).toBe('cards');
  play(store, 'both', false); // A reload before the first turn.
  expect(page.matchNews('both', store)).toBe('cards');
  // Both at once from New game: king powers come first, also after a reload.
  const both = memory();
  expect(page.matchNews('both', both)).toBe('powers');
  play(both, 'both', false);
  expect(page.matchNews('both', both)).toBe('powers');
  // The mark of an older version ends the first line too.
  const old = memory(); old.setItem(PROGRESS_KEY, JSON.stringify({ ...NO_PROGRESS, games: 2, tried: true }));
  expect(page.matchNews('powers', old)).toBeUndefined();
  expect(page.matchNews('both', old)).toBeUndefined();
});
it('nothing is new for a player who has played with powers and cards, and a browser that keeps nothing says it once', async () => {
  vi.resetModules();
  const page = await import('./progress'), store = memory();
  store.setItem(PROGRESS_KEY, JSON.stringify({ games: 9, powers: true, cards: true, tried: true, hasPlayedPowersOrCards: true }));
  for (const setup of ['pieces', 'powers', 'cards', 'both'] as const) expect(page.matchNews(setup, store)).toBeUndefined();
  const none = { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } };
  expect(page.matchNews('powers', none)).toBe('powers');
  page.newsTold('powers', none);
  expect(page.matchNews('powers', none)).toBeUndefined();
});
it('a look at the switches of New game writes nothing, so "Try cards" stays; only the start of a match does', () => {
  expect(source('setup-table.ts')).not.toContain('noteSetup');
  expect(source('main.ts').match(/noteSetup\(/g)).toHaveLength(1);
});
it('the result card puts the offer beside Rematch; each game end counts once', () => {
  const main = source('main.ts');
  // A Daily Puzzle or Gauntlet card keeps only Home: its own screens come next.
  expect(main).toContain("actions.append(...gauntletActive ? [] : [rematch, ...offers], button('Home'");
  expect(main).not.toContain("'See the game'");
  expect(main).toContain('const offers = !fight ? resultOffers(lost) :');
  expect(main).toContain("shareFor.set(card, pictureButton(summary, player, game.rules.kings, announce, body, refit));"); // one name in a battle and in a match
  expect(main).toContain('if (summary) shareFor.set(block, pictureButton(summary, state.view.seat, game.rules.kings, announce, body, refit));');
  expect(main).toContain('if (share) actions.append(share());');
  expect(main).toContain("if (!table && result.querySelector('.play-result-try'))");
  expect(main).toMatch(/notePlayed\(setup\);/);
  // The first line reads the progress before this start changes it, and the first turn of the player ends it.
  expect(main.indexOf('matchNews(freshDraft')).toBeLessThan(main.indexOf('noteSetup(setup);'));
  expect(main).toContain('if (matchIsNew) { newsTold(matchIsNew); matchIsNew = undefined; }');
  // Solo checkmate or draw, solo resignation, a live online end. A reload of a finished card does not count, nor a puzzle or Gauntlet battle.
  // Online has its own counter. All three solo endings share the stale-write guard, and so does the win that the page of a crown keeps first.
  expect(main.match(/countGame\(gameType\(game\.rules\)\)/g)).toHaveLength(2);
  expect(main.match(/recordFinishedMatch\(\);/g)).toHaveLength(4);
  expect(main).toContain('if (!recorded) recordFinishedMatch();');
  expect(main).toContain('recordFinishedMatch(); recorded = true;');
  expect(main).toMatch(/if \(save\(true\)\) store\(ARRANGE_KEY, 'null'\);\s*recordFinishedMatch\(\);/);
  // The next level goes with the progress of the finished game, never for the short battle, and one tap starts the match.
  expect(main).toContain("if (!battleAt(game)) countOffer(gameLevel, end === 'win', gameType(game.rules), undefined, !!resultCrown && !resultCrown.ghost);");
  expect(main).toContain('quickDraft(changeDraft(next, { level: up, setup: gameType(game.rules) }))');
  // A lost card never has it, also when a full device could not count the match.
  expect(main).toContain('const up = !lost && normalBotMatch() ? offeredLevel(gameLevel) : undefined;');
  expect(source('reading-b.css')).toContain('.play-game .play-result .play-result-solo { grid-template-columns: repeat(2, minmax(0, 1fr));');
});
it('New Game starts the player as Light and hides no switch behind a button', () => {
  const setup = source('setup-table.ts');
  expect(setup).not.toContain('homeText.side');
  expect(setup).not.toContain('sideText');
  expect(setup).toContain("if (draft.player || draft.sideChoice !== 'light') draft = changeDraft(draft, { sideChoice: 'light' });");
  expect(setup).not.toMatch(/moreToggle|folded\(/);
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

it('Retry move one is also unscored until an ordinary match begins', () => {
  const store = memory();
  const history: { lan: string }[] = [];
  markRetry(history);
  expect(secondTry(history, store)).toBe(true);
  history.push({ lan: 'a2-a3' });
  expect(secondTry(history, store)).toBe(true);
  noteSecondTry(undefined, store);
  expect(secondTry([{ lan: 'a2-a3' }], store)).toBe(false);
});
