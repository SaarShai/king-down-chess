import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';

const filename = new URL('./main.ts', import.meta.url);
const source = readFileSync(filename, 'utf8');
const declarations = parseSync(filename.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['finish', 'sendOnline', 'passTurn', 'endSeal', 'playReply', 'closeStaleDialogs'].includes(node.id?.name ?? ''));
// Run the play screen's real End turn and turn hand-off with stub collaborators.
const page = transformSync(filename.pathname, declarations.map(node => source.slice(node.start, node.end)).join('\n')).code;

function screen({ online = false, free = false, end = 'playing', clock = null as unknown, timeOut = (() => {}) as () => void, flashGain = (() => {}) as (ms: number) => void } = {}) {
  const cancel = vi.fn(), seal = vi.fn(() => ({ cancel, finish: () => {} })), edgeLight = vi.fn(), noop = () => {};
  const plate = { dataset: {} as Record<string, string>, style: new Map<string, string>() };
  const style = { setProperty: (key: string, value: string) => plate.style.set(key, value), removeProperty: (key: string) => plate.style.delete(key) };
  const game = { history: [], pos: {}, status: 'playing', context: { inCheck: () => false, status: () => end } };
  const scope: Record<string, unknown> = {
    seal, edgeLight, cue: noop, pulse: noop, later: noop, streak: noop, at: noop, onFrame: noop,
    controls: { finish: { dataset: plate.dataset, style } }, sealing: [], SEAL_MS: 420, tween: () => ({ cancel: noop }), detail: { querySelectorAll: () => [] },
    screen: { dataset: {} }, beat: undefined, casting: undefined, generation: 0, boardReplay: { play: () => Promise.resolve() }, gameDialog: undefined, resignDialog: undefined, decision: undefined, seatRings: [{}, {}], nodes: { state: {}, title: {} },
    onlineActive: online, onlineState: undefined, people: { controller: { send: async () => true } },
    gameHelp: undefined, arrangement: undefined, ended: false, thinking: false, choice: [], writer: { blocked: false }, saveBlocked: () => false, gauntletActive: false, gauntletRun: null, gauntletSkill: null, gauntletBoss: null, playingAction: null, fault: null,
    clock, timeOut, flashGain, performance: { now: () => 1000 },
    freeText: () => free ? 'Haste is spent. Move again, or End turn.' : '',
    draft: { canFinish: true, position: {}, commit: () => { game.status = end; return [{}]; } },
    drama: { committed: noop, handOver: noop },
    game, board: undefined, trySpotlight: null, matchIsNew: undefined, skipBoard: noop, rushBoard: noop, turnText: noop, turnActions: noop, clearChoice: noop, save: noop, firstMatch: () => false,
    liveGame: true, stopGameTime: noop, normalBotMatch: () => true, recordFinishedMatch: vi.fn(),
    scroll: undefined, showResult: noop, finalCheckCue: noop, reply: async () => {}, announce: noop, text: { sent: '' }, coach: null,
  };
  runInNewContext(page, scope, { filename: filename.pathname });
  return { scope, seal, cancel, plate, edgeLight, finish: scope.finish as () => Promise<void>, passTurn: scope.passTurn as (out: boolean, sealed?: boolean) => void };
}

it('marks the first full match as played with its first own turn, and never a battle', async () => {
  for (const [first, battle, stored] of [[true, undefined, ['pieces']], [true, {}, []], [false, undefined, []]] as const) {
    const { scope, finish } = screen(), kept: string[] = [];
    Object.assign(scope, { firstMatch: () => first, battleAt: () => battle, GAME_KEY: 'type', setup: 'pieces', store: (key: string, value: string) => { expect(key).toBe('type'); kept.push(value); } });
    await finish();
    expect(kept).toEqual(stored);
  }
});

it('seals the player own End turn, offline and online', async () => {
  for (const online of [false, true]) {
    const { finish, seal, edgeLight } = screen({ online });
    await finish();
    expect(seal, online ? 'online' : 'offline').toHaveBeenCalledOnce();
    expect(edgeLight).not.toHaveBeenCalled();
  }
});

it('does not seal an End turn after a free action alone, or a turn that ends the game', async () => {
  for (const options of [{ free: true }, { end: 'checkmate' }, { online: true, end: 'checkmate' }, { online: true, free: true }]) {
    const { scope, finish, seal } = screen(options);
    await finish();
    if (options.online) expect(scope.recordFinishedMatch).not.toHaveBeenCalled();
    expect(seal, JSON.stringify(options)).not.toHaveBeenCalled();
  }
});

it('does not seal the turn that comes back from the opponent', () => {
  const { passTurn, seal } = screen();
  passTurn(false);
  expect(seal).not.toHaveBeenCalled();
});

it('only waits for the next paint when returning to an ordinary Bot game', () => {
  const { scope, passTurn } = screen();
  const later = vi.fn();
  scope.later = later;
  passTurn(false);
  scope.trySpotlight = {};
  passTurn(false);
  expect(later.mock.calls.map(([ms]) => ms)).toEqual([1, 0]);
});

it('clears the seal, its line and the plate shade when a reply plays or the turn comes back before 420 ms', async () => {
  for (const back of ['reply', 'turn'] as const) {
    const { scope, finish, cancel, plate, passTurn } = screen();
    await finish();
    expect(plate.dataset.sealed, back).toBe('');
    if (back === 'reply') void (scope.playReply as (steps: unknown[], view: unknown) => Promise<void>)([], {}); else passTurn(false);
    expect(cancel, back).toHaveBeenCalledOnce();
    expect(plate.dataset.sealed, back).toBeUndefined();
    expect(plate.style.has('--wait-shade'), back).toBe(false);
  }
});

it('clears the online seal when the server result ends the game (a repetition the position alone does not show)', async () => {
  const { scope, finish, cancel, plate } = screen({ online: true });
  await finish();
  (scope.closeStaleDialogs as () => void)();
  expect(cancel).toHaveBeenCalledOnce();
  expect(plate.dataset.sealed).toBeUndefined();
});

it('closes a decision when cancellation releases its history layer before the dialog closes', () => {
  const { scope } = screen();
  const close = vi.fn();
  const dispatchEvent = vi.fn((event: Event) => {
    expect(event.type).toBe('cancel');
    scope.decision = undefined;
  });
  scope.Event = Event;
  scope.decision = { element: { open: true, dispatchEvent, close } };
  (scope.closeStaleDialogs as () => void)();
  expect(dispatchEvent).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledExactlyOnceWith('cancel');
  expect(scope.decision).toBeUndefined();
});

it('keeps the brass plate and its shade for the seal only: an End turn with no seal marks nothing', () => {
  const { passTurn, plate } = screen();
  passTurn(true, false);
  expect(plate.dataset.sealed).toBeUndefined();
  expect(plate.style.size).toBe(0);
});

it('an online Send clears the card beat and the landing that has not come yet: the seal has the moment', async () => {
  const { scope, finish } = screen({ online: true });
  const cast = vi.fn(), action = { before: {}, move: {} };
  // What skipBoard does with the beat and the action; its own test is in drama.test.ts.
  Object.assign(scope, { casting: { cancel: cast, finish: () => {} }, playingAction: action, skipBoard: () => { cast(); scope.playingAction = null; } });
  await finish();
  expect(cast).toHaveBeenCalledOnce();
  // The landing starts a beat only while its action plays (main.ts animate).
  expect(scope.playingAction).toBeNull();
});

it('an online Send tells the blow that has not landed, and its check horn, before the seal: as against the Bot', async () => {
  // A mate has its own horn, when the server has taken the turn.
  for (const [checks, shown, told, end] of [[true, false, ['skip', 'horn', 'seal']], [true, true, ['skip', 'seal']], [false, false, ['skip', 'seal']], [true, false, ['skip'], 'checkmate']] as const) {
    const { scope, finish } = screen({ online: true, end }), order: string[] = [], game = scope.game as { context: { inCheck: () => boolean } };
    game.context.inCheck = () => checks;
    Object.assign(scope, { playingAction: { before: {}, move: {} }, checkShown: shown, skipBoard: () => { order.push('skip'); scope.playingAction = null; },
      finalCheckCue: () => order.push('horn'), seal: () => { order.push('seal'); return { cancel() {}, finish() {} }; } });
    await finish();
    expect(order).toEqual(told);
  }
});

it('a quick End turn cuts nobody: the board plays the rest of the move faster, the Bot waits for it, and so does the end of the match', async () => {
  for (const end of ['playing', 'checkmate'] as const) {
    let stands!: () => void; const { scope, finish } = screen({ end }), skipBoard = vi.fn(), reply = vi.fn(), showResult = vi.fn(), air = new Promise<void>(done => { stands = done; });
    Object.assign(scope, { skipBoard, reply, showResult, rushBoard: () => air });
    const done = finish(); await Promise.resolve(); expect(skipBoard).not.toHaveBeenCalled(); expect(showResult).not.toHaveBeenCalled(); expect(scope.thinking).toBe(end !== 'playing');
    if (end === 'playing') expect(reply).toHaveBeenCalledExactlyOnceWith(air); else expect(reply).not.toHaveBeenCalled();
    stands(); await done; expect(showResult).toHaveBeenCalledTimes(Number(end !== 'playing')); expect(scope.thinking).toBe(false);
    expect(scope.recordFinishedMatch).toHaveBeenCalledTimes(Number(end !== 'playing'));
  }
  // The player leaves for another match before he stands: no result comes there.
  let stands!: () => void; const { scope, finish } = screen({ end: 'checkmate' }), showResult = vi.fn(); Object.assign(scope, { showResult, rushBoard: () => new Promise<void>(done => { stands = done; }) });
  const done = finish(); scope.generation = 1; stands(); await done; expect(showResult).not.toHaveBeenCalled();
});

it('Speed Play: End turn ends the clock turn once, after the commit; a spent clock ends the game instead', async () => {
  const order: string[] = [];
  const clock = { lost: () => false, turnEnd: vi.fn(() => { order.push('turnEnd'); return { gainedMs: 3000 }; }) };
  const flashGain = vi.fn();
  const { finish } = screen({ clock, flashGain });
  await finish();
  expect(clock.turnEnd).toHaveBeenCalledExactlyOnceWith(1000);
  expect(flashGain).toHaveBeenCalledExactlyOnceWith(3000);
  const timeOut = vi.fn(), turnEnd = vi.fn();
  const spent = screen({ clock: { lost: () => true, turnEnd }, timeOut });
  await spent.finish();
  expect(timeOut).toHaveBeenCalledOnce();
  expect(turnEnd).not.toHaveBeenCalled();
  expect(spent.seal).not.toHaveBeenCalled();
});

it('receiving a draw offer during a draft does not let the next Send decline it by surprise', async () => {
  const { scope, finish } = screen({ online: true });
  const send = vi.fn(), onlineDecision = vi.fn(), onlineState = { phase: 'staged', draw: 'theirs' };
  Object.assign(scope, { onlineState, onlineDecision, people: { controller: { send } } });
  await finish();
  expect(send).not.toHaveBeenCalled();
  expect(onlineDecision).toHaveBeenCalledWith('send', expect.anything(), onlineState);
});
