import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../../game';
import { SAVE_KEY } from '../../../screen/save';
import { NOTICE_KEY, startPlatform } from '../../platform';
import { openingAtPlay, rememberPlay, storageBlocked } from './visit';
import { GAME_KEY, SaveWriter, beforeNewGame, readStored, snapshot } from '../saved';
import { saveSeals, sealsEarned } from '../seals';
import { isBattle, metKings, playOpens } from './path';
import { BATTLES, FIRST_BATTLE, KINGS_LIGHT, battleAt, battleGame } from './battle';
import { FIRST_DEAL } from '../../../first-deal';
import { DraftTurn } from '../turn';

vi.mock('../../ui/kit.js', () => ({ button: () => {} }));
vi.mock('../main', () => ({}));
afterEach(() => vi.unstubAllGlobals());

function device() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  vi.stubGlobal('location', new URL('https://game.test/next.html'));
  vi.stubGlobal('dispatchEvent', vi.fn());
  vi.stubGlobal('navigator', {});
  return async () => {
    const root = { dataset: {}, replaceChildren() {}, hasChildNodes: () => true };
    vi.stubGlobal('document', { querySelector: () => root, documentElement: { toggleAttribute: vi.fn() } });
    await startPlatform();
    return openingAtPlay();
  };
}

it('still opens Capture the Queen after every load, until Skip is remembered without a save', async () => {
  const load = device();
  expect(await load()).toBe(0);
  expect(localStorage.getItem(NOTICE_KEY)).toBe('1');
  expect(await load()).toBe(0);
  expect(await load()).toBe(0);
  rememberPlay();
  expect(await load()).toBeUndefined();
  expect(localStorage.getItem('kingdown.save')).toBeNull();
  expect(localStorage.getItem('kingdown.three-seals.v1')).toBeNull();
  expect(localStorage.getItem(NOTICE_KEY)).toBe('1');
});

it('resumes the next unfinished exercise and goes straight to the Bot after all three', async () => {
  const load = device();
  await load();
  saveSeals(1);
  expect(await load()).toBe(1);
  saveSeals(2);
  expect(await load()).toBe(2);
  saveSeals(3);
  expect(await load()).toBeUndefined();
});

it('opens the first exercise after a setting is changed, but not for a match that has started', async () => {
  // The real Play button of main.ts, and the save that the page itself writes.
  const file = new URL('../main.ts', import.meta.url), source = readFileSync(file, 'utf8');
  const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
    .filter(node => node.type === 'FunctionDeclaration' && ['quickBot', 'newcomer', 'taughtArmy', 'newPlayer', 'firstMatch'].includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code;
  const play = (fullMatch = false, fought = false) => {
    const openSeal = vi.fn(), start = vi.fn(), startBattle = vi.fn();
    runInNewContext(code + '\nquickBot', {
      openSeal, start, startBattle, fought, matchPlayed: false, playOpens, openingAtPlay, storageBlocked, readStored, GAME_KEY, localStorage, loadProgress: () => ({ games: 0 }), people: undefined, next: {}, quickDraft: (next: object) => next,
      shell: { route: { place: 'play' }, settled: (run: () => void) => run() }, starting: 0, document: { querySelector: () => null }, replacement: () => '', sessionPanel: () => null, setButtonState() {},
    })({ isConnected: true }, fullMatch);
    expect(openSeal.mock.calls.length + start.mock.calls.length + startBattle.mock.calls.length).toBe(1);
    return startBattle.mock.calls.length ? 'battle' : openSeal.mock.calls.length ? 'exercise ' + openSeal.mock.calls[0][0] : 'match';
  };
  const prefs = { skill: 'casual', coords: false, sound: true, vibration: true, pace: 'normal' } as const;
  const board = () => snapshot(new DraftTurn(new Game('RNBQKBNR')), null, 0);
  const setting = (coords: boolean) => new SaveWriter(() => {}).settings({ ...prefs, coords }, board);
  const load = device();
  await load();
  expect([readStored().kind, play(), play(true)]).toEqual(['none', 'exercise 0', 'match']);
  setting(false); setting(true);
  expect([readStored().kind, play()]).toEqual(['empty', 'exercise 0']);
  // The first two exercises come from Play. The third stays in Learn, and the battle takes its place.
  saveSeals(1);
  expect(play()).toBe('exercise 1');
  saveSeals(2);
  expect(play()).toBe('battle');
  expect(play(true)).toBe('match');
  rememberPlay();
  expect(play()).toBe('battle');
  // A browser that keeps nothing remembers the battle for this visit.
  expect(play(false, true)).toBe('match');
  // A started match with no move yet. Its type key can be missing when the save came from an older page or an account.
  await device()();
  const writer = new SaveWriter(() => {});
  beforeNewGame(writer); writer.game(board(), prefs, true);
  expect([readStored().kind, play()]).toEqual(['empty', 'match']);
  const { gameAt, ...older } = JSON.parse(localStorage.getItem(SAVE_KEY)!);
  expect(gameAt).toBeGreaterThan(0);
  localStorage.setItem(SAVE_KEY, JSON.stringify(older));
  expect([readStored().kind, play()]).toEqual(['empty', 'match']);
});

it('returns to full setup after one battle and preserves a legacy save with powers', async () => {
  const file = new URL('../main.ts', import.meta.url), source = readFileSync(file, 'utf8');
  const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
    .filter(node => node.type === 'FunctionDeclaration' && ['keepKings', 'firstMatch'].includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code;
  const page = (setup = 'pieces', matchPlayed = false, games = 0) => {
    const scope: any = { readStored, GAME_KEY, localStorage, matchPlayed, people: undefined, metKings, loadProgress: () => ({ games }), setup, options: { king: 'own' }, next: 'old', changeDraft: () => 'new', accepted: () => ({}) };
    runInNewContext(`${code}\nconst saved = readStored(); keepKings(metKings(saved, false));`, scope);
    return [scope.setup, scope.options.king.power ?? scope.options.king, scope.options.opponentKing?.power, scope.next];
  };
  const prefs = { skill: 'casual', coords: false, sound: true, vibration: true, pace: 'normal' } as const;
  await device()();
  const writer = new SaveWriter(() => {});
  const keep = (game: Game, resigned: 0 | 1 | null = null) => { beforeNewGame(writer); writer.game(snapshot(new DraftTurn(game), resigned, 0), prefs, true); };
  const pieces = ['pieces', 'own', undefined, 'old'], powers = ['powers', 'HolyLight', 'Darkness', 'new'];
  expect(page()).toEqual(pieces);
  keep(battleGame(), 1); expect(page()).toEqual(pieces);
  expect(page('pieces', false, 1)).toEqual(pieces); // a full match is known: no road
  keep(battleGame(), 0); expect(page()).toEqual(pieces);
  keep(battleGame()); expect(page()).toEqual(pieces); // it goes on behind Continue
  // A legacy battle with powers, won, lost or left halfway, the whole army has the two kings that the player met.
  for (const resigned of [1, 0, null] as const) { keep(battleGame(KINGS_LIGHT), resigned); expect(page()).toEqual(powers); }
  // A choice of the player wins, and so does his first turn in a full match.
  expect(page('both')).toEqual(['both', 'own', undefined, 'old']);
  expect(page('pieces', true)).toEqual(pieces);
  localStorage.setItem(GAME_KEY, 'pieces'); expect(page()).toEqual(pieces);
  keep(battleGame(), 1); expect(page()).toEqual(pieces);
  expect(BATTLES[0]).toBe(FIRST_BATTLE);
});

it('keeps the first army until the player has made a turn in a full match', async () => {
  const file = new URL('../main.ts', import.meta.url), source = readFileSync(file, 'utf8');
  const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
    .filter(node => node.type === 'FunctionDeclaration' && ['newcomer', 'taughtArmy', 'newPlayer', 'firstMatch'].includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code;
  const says = (games = 0, matchPlayed = false) => runInNewContext(`${code}\n[taughtArmy(readStored()), newcomer(readStored())]`, {
    isBattle, readStored, storageBlocked, GAME_KEY, localStorage, fought: false, matchPlayed, people: undefined, loadProgress: () => ({ games }),
  }).join();
  const prefs = { skill: 'casual', coords: false, sound: true, vibration: true, pace: 'normal' } as const;
  await device()();
  expect(says()).toBe('true,true');
  const writer = new SaveWriter(() => {});
  const keep = (game: Game, resigned: 0 | 1 | null = null) => { beforeNewGame(writer); writer.game(snapshot(new DraftTurn(game), resigned, 0), prefs, true); };
  // The battle is won, and the whole army stands on the board. Back, before a turn: the same army waits, and no exercise.
  keep(battleGame(), 1);
  expect([readStored().kind, says(1)]).toEqual(['finished', 'true,false']);
  keep(new Game(FIRST_DEAL));
  expect([readStored().kind, says(1), says()]).toEqual(['empty', 'true,false', 'true,false']);
  // The first own turn stores the type of the match (finish in main.ts), so every later match draws.
  localStorage.setItem(GAME_KEY, 'pieces');
  expect([says(1), says()]).toEqual(['false,false', 'false,false']);
  // A browser that keeps nothing: the visit remembers the turn. The first army never comes twice.
  vi.stubGlobal('localStorage', { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } });
  expect([readStored().kind, says(), says(0, true)]).toEqual(['blocked', 'true,true', 'false,true']);
});

it('gives the first army after a battle that was left halfway', async () => {
  const file = new URL('../main.ts', import.meta.url), source = readFileSync(file, 'utf8');
  const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
    .filter(node => node.type === 'FunctionDeclaration' && ['taughtNext', 'taughtArmy', 'newPlayer', 'firstMatch'].includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code;
  const says = () => { const saved = readStored(); return runInNewContext(`${code}\ntaughtNext(saved, resume)`, {
    saved, resume: saved.resume ?? null, battleAt, isBattle, GAME_KEY, localStorage, matchPlayed: false, people: undefined, loadProgress: () => ({ games: 0 }),
  }); };
  const prefs = { skill: 'casual', coords: false, sound: true, vibration: true, pace: 'normal' } as const;
  await device()();
  const writer = new SaveWriter(() => {});
  const keep = (game: Game, turns = 0) => { while (turns--) game.play(game.legal[0]); beforeNewGame(writer); writer.game(snapshot(new DraftTurn(game), null, 0), prefs, true); };
  // Home, then New match: the battle waits behind Continue, and the next match is still the first full one.
  keep(battleGame()); expect([readStored().kind, says()]).toEqual(['resume', true]);
  keep(battleGame(), 2); expect([readStored().kind, says()]).toEqual(['resume', true]);
  // A full match that waits after the first own turn has stored its type: the next one draws.
  localStorage.setItem(GAME_KEY, 'pieces');
  keep(new Game(FIRST_DEAL), 2); expect([readStored().kind, says()]).toEqual(['resume', false]);
  keep(battleGame(), 2); expect(says()).toBe(false);
});

// Keep last: the mark of a blocked visit stays in the module.
it('goes on from exercise to exercise in one visit when the browser blocks storage', () => {
  const refuse = () => { throw new Error('SecurityError'); };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
  expect([storageBlocked(), openingAtPlay()]).toEqual([true, 0]);
  saveSeals(1);
  expect([sealsEarned(), openingAtPlay()]).toEqual([1, 1]);
  rememberPlay();
  expect(openingAtPlay()).toBeUndefined();
});
