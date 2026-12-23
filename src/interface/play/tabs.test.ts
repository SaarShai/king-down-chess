import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { SAVE_KEY, type Save } from '../../screen/save';
import { gameKeyOf, levelOf, readStored, SaveWriter, savedPlayTime, snapshot } from './saved';
import { SoloClock, newClock } from './solo-clock';
import { DraftTurn } from './turn';

// The real functions of main.ts, with two tabs on one storage. A name that a test does not give takes any call.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const program = parseSync(file.pathname, source).program.body;
const functions = program.filter(node => node.type === 'FunctionDeclaration' && ['startOver', 'renderPlace'].includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end));
const listeners = source.match(/^(?:const clockShown = .+|document\.addEventListener\('visibilitychange', \(\) => \{ if .+|addEventListener\('pagehide', \(\) => .+)$/gm)!;
const code = transformSync(file.pathname, `${functions.join('\n')}\nfunction listen() { ${listeners.join('\n')} }`).code;
const soft: any = new Proxy(function () {}, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : soft, set: () => true, apply: () => undefined });
function page(known: Record<string, unknown>): any {
  const scope = new Proxy(known, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
  });
  return Object.assign(known, new Function('page', `with (page) { ${code}; return { startOver, renderPlace, listen }; }`)(scope));
}

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => store.delete(key), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } });
});
afterEach(() => { vi.unstubAllGlobals(); });
const prefs = { skill: 'casual', coords: true, sound: false, pace: 'normal', vibration: true } as const;
const stored = (): Save => JSON.parse(store.get(SAVE_KEY)!);
/** A tab with a match of its own after one move, saved. */
function tab(move: string) {
  const game = new Game('RNBQKBNR'), writer = new SaveWriter(() => {}), clock = new SoloClock(newClock('fast')!);
  const save = (resigned: 0 | 1 | null = null) => writer.game(snapshot(new DraftTurn(game), resigned, 0, 0, undefined, clock.state(0)), prefs, true);
  game.play(game.legal.find(m => game.context.toLan(game.pos, m) === move)!); writer.replace(); save();
  return { game, writer, clock, save };
}

it('asks before a result card ends a match that another tab has begun, and only then', () => {
  const a = tab('e2-e4'), run = vi.fn(), open = vi.fn();
  let confirm = () => {};
  const card = page({ onlineActive: false, writer: a.writer, replacement: () => gameKeyOf(readStored()), text: {}, screen: { append() {} },
    confirmDialog: (options: { onConfirm(): void }) => { confirm = options.onConfirm; return { element: { addEventListener() {}, remove() {} }, open }; } });
  a.save(0);
  card.startOver({}, run); // Its own finished match.
  expect([run.mock.calls.length, open.mock.calls.length]).toEqual([1, 0]);
  tab('d2-d4');
  card.startOver({}, run);
  expect([run.mock.calls.length, open.mock.calls.length]).toEqual([1, 1]);
  confirm();
  expect(run).toHaveBeenCalledTimes(2);
  // A person game leaves the match against the Bot in storage, also when this tab saved it.
  const solo = tab('e2-e4');
  Object.assign(card, { writer: solo.writer, onlineActive: true });
  card.startOver({}, run);
  expect([run.mock.calls.length, open.mock.calls.length]).toEqual([2, 2]);
});

it('opens the stored match on Browser Forward when another tab has played, and else the one it left', () => {
  const a = tab('e2-e4'), start = vi.fn();
  const forward = () => { start.mockClear(); at.renderPlace({ place: 'game' }); return start.mock.calls[0]?.[0]; };
  const at = page({ liveGame: true, ended: false, inMemory: () => false, writer: a.writer, game: a.game, draft: null, player: 0, ownLevel: () => 'casual', start, readStored, levelOf, savedPlayTime,
    reload: false, gauntletActive: false, gauntletRun: null, onlineActive: false, openingPractice: undefined, mountLinkedPuzzle: () => false, tryDraftFromSearch: () => null, gauntletLink: () => false, location: { search: '' }, document: { body: { dataset: {} } },
    shell: { firstDraw: false, route: { place: 'game' }, go: vi.fn() } });
  expect(forward().game).toBe(a.game);
  // Another tab thinks for 40 seconds on the same match, and then plays another one.
  store.set(SAVE_KEY, JSON.stringify({ ...stored(), clock: { ...stored().clock!, leftMs: 40_000 } }));
  expect(forward().clock.leftMs).toBe(40_000);
  const b = tab('d2-d4');
  expect(forward().game.history.map((h: { lan: string }) => h.lan)).toEqual(b.game.history.map(h => h.lan));
});

it('saves the clock of a hidden or closing page only from the board', () => {
  const save = vi.fn(), on: Record<string, () => void> = {}, listen = (name: string, run: () => void) => { on[name] = run; };
  const at = page({ liveGame: true, ended: false, onlineActive: false, clock: {}, clockFrame() {}, save, shell: { route: { place: 'game' } }, addEventListener: listen, document: { hidden: true, addEventListener: listen } });
  at.listen();
  on.visibilitychange(); on.pagehide();
  expect(save.mock.calls).toEqual([[false], [false]]);
  at.shell.route.place = 'play';
  on.visibilitychange(); on.pagehide();
  expect(save).toHaveBeenCalledTimes(2);
});
