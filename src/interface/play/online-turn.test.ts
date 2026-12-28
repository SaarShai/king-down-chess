import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { timeLeft, urgent } from '../people/words';

const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const declarations = parseSync(file.pathname, source).program.body;
function bind(names: string[], scope: object) {
  const code = declarations.filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? ''))
    .map(node => source.slice(node.start, node.end)).join('\n');
  runInNewContext(transformSync(file.pathname, code).code, scope);
}
/** The few parts of an element that these two functions use. */
function node(tag = '', _class = '', words = '') {
  const attributes: Record<string, string> = {};
  const self = { tag, words, hidden: false, isConnected: true, dataset: {} as Record<string, string>, children: [] as unknown[], attributes,
    get textContent(): string { return self.words + self.children.map(child => (child as { textContent?: string }).textContent ?? '').join(''); },
    set textContent(value: string) { self.words = value; self.children = []; },
    append(...parts: unknown[]) { self.children.push(...parts); }, replaceChildren(...parts: unknown[]) { self.children = parts; },
    setAttribute(name: string, value: string) { attributes[name] = value; }, removeAttribute(name: string) { delete attributes[name]; } };
  return self;
}
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
afterEach(() => { vi.useRealTimers(); });

function clock(left: number | null, more: { mine?: boolean; phase?: string; speed?: string; ended?: boolean; ownLabel?: boolean } = {}) {
  vi.useFakeTimers();
  const end = Date.now() + (left ?? 0), side = node(), turnClock = node(), update = vi.fn();
  const state = () => ({ phase: more.phase ?? 'your-move', view: { speed: more.speed ?? 'daily' }, clock: { left: left == null ? null : end - Date.now(), mine: more.mine ?? true } });
  const scope = { clearTimeout, window: { setTimeout }, turnClockTick: 0, turnClock, ended: !!more.ended, player: 0, onlineActive: true, timeLeft, urgent, update,
    el: node, tableMark: () => ({}), statusParts: (target: { textContent: string }, parts: string[]) => { target.textContent = parts.filter(Boolean).join(' | '); },
    people: { controller: { state } }, screen: { isConnected: true, querySelector: (query: string) => query === '.opponent-clock' ? side : more.ownLabel ? {} : null } };
  bind(['paintOnlineClock'], scope);
  (scope as unknown as { paintOnlineClock(value: unknown): void }).paintOnlineClock(state());
  return { side, turnClock, update };
}

it('shows your exact time on your turn and says "Due soon" in the last 24 hours', () => {
  const calm = clock(2.6 * DAY);
  expect(calm.turnClock).toMatchObject({ hidden: false, textContent: '2d 14h left', dataset: { soon: 'false' }, attributes: { 'aria-label': 'You have 2 days 14 hours left' } });
  expect(calm.side.textContent).toBe('Black');
  expect(clock(DAY).turnClock.dataset.soon).toBe('false');
  const soon = clock(DAY - 1).turnClock;
  expect(soon).toMatchObject({ textContent: '23h 59m leftDue soon', dataset: { soon: 'true' }, attributes: { 'aria-label': 'Due soon. You have 23 hours 59 minutes left' } });
  // A game with minutes for each move is always short, so the words "Due soon" say nothing there.
  expect(clock(4 * MINUTE, { speed: 'live' }).turnClock).toMatchObject({ hidden: false, textContent: '4m left', dataset: { soon: 'false' } });
});
it('keeps "They have" for the opponent on their turn', () => {
  const their = clock(2.6 * DAY, { mine: false, phase: 'their-move' });
  expect(their.turnClock.hidden).toBe(true);
  expect(their.side.textContent).toBe('They have 2d\u00a014h\u00a0left');
  expect(their.side.attributes).toEqual({ role: 'timer', 'aria-label': 'They have 2 days 14 hours left' });
  expect(clock(2.6 * DAY, { mine: false, phase: 'their-move', ownLabel: true }).side.textContent).toBe('Black | 2d\u00a014h\u00a0left');
});
it('hides the clock without a deadline, after it, while a turn is sent and after the game', () => {
  for (const shown of [clock(null), clock(0), clock(-1), clock(DAY, { phase: 'sending' }), clock(DAY, { phase: 'checking' }), clock(DAY, { ended: true })]) {
    expect(shown.turnClock.hidden).toBe(true); expect(shown.side.textContent).toBe('Black'); expect(shown.side.attributes).toEqual({});
  }
});
it('paints the clock again when its words change, and updates the game at zero', () => {
  const { turnClock, update } = clock(2.5 * MINUTE);
  vi.advanceTimersByTime(30_000); expect(turnClock.textContent).toContain('2m left');
  vi.advanceTimersByTime(1); expect(turnClock.textContent).toContain('1m left');
  vi.advanceTimersByTime(MINUTE); expect(turnClock.textContent).toContain('<1m left');
  expect(update).not.toHaveBeenCalled();
  vi.advanceTimersByTime(MINUTE); expect(update).toHaveBeenCalledOnce();
});
it('does not read the ticking clock to a screen reader', () => {
  expect(source).toContain("turnClock.setAttribute('role', 'timer'); turnClock.setAttribute('aria-live', 'off');");
});

type Offer = { id: string; name: string };
function next(first: Offer[] | Error, second: Offer[] | Error = first) {
  const name = node(), button = Object.assign(node(), { querySelector: () => name }), marks = new Set(['data-watching']);
  const reply = (value: Offer[] | Error) => value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  const waitingGames = vi.fn().mockImplementationOnce(() => reply(first)).mockImplementation(() => reply(second)), toast = vi.fn();
  const screen = { isConnected: true, querySelector: (query: string) => query === '.play-wait-home' ? { classList: { toggle: (key: string, on: boolean) => { if (on) marks.add(key); else marks.delete(key); } } } : button, hasAttribute: (key: string) => marks.has(key), toggleAttribute: (key: string, on: boolean) => { if (on) marks.add(key); else marks.delete(key); } };
  const scope = { nextUp: undefined, asked: null as string | null, nextUpFor: '', findingNext: false, onlineActive: true, screen, people: { waitingGames, host: { toast } },
    shell: { route: { place: 'online', entry: 'one' }, go: vi.fn(), settled: (run: () => void) => run() }, home: vi.fn(), showGameMessage: vi.fn(), personText: { noNextGame: 'none' }, placeWords: () => {} };
  bind(['offerNextGame', 'paintNextGame', 'openNextGame'], scope);
  const page = scope as typeof scope & { offerNextGame(view: object, watching: boolean): void; openNextGame(): Promise<void> };
  return { page, button, name, marks, waitingGames, toast, offer: async (watching = true, revision = 1) => { page.offerNextGame({ game_id: 'one', revision }, watching); await new Promise(done => setTimeout(done)); } };
}
const bo = { id: 'two', name: 'bo' }, cy = { id: 'three', name: 'cy' };

it('lets the next game wait while a friend asks something', async () => {
  const some = next([bo]); some.page.asked = 'win'; await some.offer();
  expect(some.button.hidden).toBe(true);
  some.page.asked = null; await some.offer();
  expect(some.button.hidden).toBe(false);
});

it('offers the next game only while you wait and another game waits for you', async () => {
  const some = next([bo, cy]); await some.offer();
  expect(some.button).toMatchObject({ hidden: false, attributes: { 'aria-label': 'Next match bo' } }); expect(some.name.textContent).toBe('bo');
  expect(some.marks.has('play-home-tool')).toBe(true);
  await some.offer(); expect(some.waitingGames).toHaveBeenCalledOnce(); // one look for each turn, not for each update
  some.marks.delete('data-watching'); await some.offer(false, 2);
  expect(some.button.hidden).toBe(true); expect(some.marks.has('play-home-tool')).toBe(false);
  for (const games of [[], new Error('offline')]) { const none = next(games); await none.offer(); expect(none.button.hidden).toBe(true); }
});
it('checks again at the tap: the named game, the next one, or Home with a message', async () => {
  const same = next([bo, cy], [cy, bo]); await same.offer(); await same.page.openNextGame();
  expect(same.page.shell.go).toHaveBeenCalledWith({ place: 'online', entry: 'two' });
  const other = next([bo, cy], [cy]); await other.offer(); await other.page.openNextGame();
  expect(other.page.shell.go).toHaveBeenCalledWith({ place: 'online', entry: 'three' });
  const none = next([bo], []); await none.offer(); await none.page.openNextGame();
  expect(none.page.shell.go).not.toHaveBeenCalled(); expect(none.page.home).toHaveBeenCalledWith(true); expect(none.toast).toHaveBeenCalledWith('none');
  const failed = next([bo], new Error('offline')); await failed.offer(); await failed.page.openNextGame();
  expect(failed.page.home).not.toHaveBeenCalled(); expect(failed.page.showGameMessage).toHaveBeenCalledOnce(); expect(failed.button.hidden).toBe(false);
});
it('does not move you when your turn comes during the check, and a second tap does nothing', async () => {
  const back = next([bo]); await back.offer();
  const tap = back.page.openNextGame(); void back.page.openNextGame(); back.marks.delete('data-watching'); await tap;
  expect(back.waitingGames).toHaveBeenCalledTimes(2); expect(back.page.shell.go).not.toHaveBeenCalled(); expect(back.page.home).not.toHaveBeenCalled();
});

it.each(['draw', 'checking'])('keeps the %s controls attached through an unchanged poll and retires stale presses', kind => {
  const checking = kind === 'checking';
  const original = { phase: checking ? 'checking' : 'your-move', connection: 'online', view: { game_id: 'one', revision: 3 },
    draw: 'theirs', ...(checking && { request: 'turn', check: { game: 'one', tries: 2, canDiscard: true } }) };
  let state = original, mounted: ReturnType<typeof node> | undefined;
  const controller = { state: () => state, check: vi.fn(), answerDraw: vi.fn() };
  const replaceChildren = vi.fn(), onlineDecision = vi.fn();
  const scope = {
    onlineActive: true, onlineState: original, people: { controller }, answersFor: new WeakMap(), onlineDecision,
    reading: 'normal', shown: null, reader: { toggleAttribute() {} }, detail: { querySelector: () => mounted, replaceChildren },
    ended: false, thinking: checking, choice: [], draft: {}, selected: null, asked: null, fault: null, placeTurnClock() {},
    el: node, button: (label: string, opts: { onPress(): void }) => ({ label, click: opts.onPress }),
  };
  bind(['sameQuestion', 'onlineActions', 'renderReader'], scope);
  type Answers = Omit<ReturnType<typeof node>, 'children'> & { children: { label: string; click(): void }[] };
  const page = scope as typeof scope & { onlineActions(s: object): Answers; renderReader(block: Answers): void };
  const first = page.onlineActions(state);
  mounted = Object.assign(first, { parentElement: { hasAttribute: (key: string) => key === 'role' } });
  state = structuredClone(original);
  const next = page.onlineActions(state);
  expect(next).toBe(first);
  page.renderReader(next);
  expect(replaceChildren).not.toHaveBeenCalled();
  const [main, other] = first.children.slice(-2);
  expect([main.label, other.label]).toEqual(checking ? ['Check again', 'Stop checking'] : ['Accept draw', 'Decline draw']);
  main.click(); other.click();
  expect(onlineDecision).toHaveBeenCalledExactlyOnceWith(checking ? 'discard' : 'draw', checking ? other : main, original);
  const direct = checking ? controller.check : controller.answerDraw;
  expect(direct).toHaveBeenCalledOnce();
  for (const change of [{ view: { ...original.view, revision: 4 } }, { view: { ...original.view, game_id: 'two' } }, { connection: 'offline' },
    { notice: { kind: 'stale' } }, { claim: 'win' }, { request: 'draw' }, { check: { game: 'one', tries: 1, canDiscard: false } }]) {
    state = { ...original, ...change };
    expect(page.onlineActions(state)).not.toBe(first);
    main.click(); other.click();
  }
  expect(onlineDecision).toHaveBeenCalledOnce(); expect(direct).toHaveBeenCalledOnce();
});
