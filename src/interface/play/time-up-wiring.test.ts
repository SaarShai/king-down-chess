import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { Q, parseSq as sq, type Move } from '../../rules/engine';
import { SoloClock, clockFace, clockWords, newClock, type SpeedPreset } from './solo-clock';
import { text } from './texts';
import { atZero } from './time-up';
import { DraftTurn } from './turn';

// The real clock frame and the real End turn of main.ts, on a match of its own (the harness of tabs.test.ts).
// A name that a test does not give takes any call.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const program = parseSync(file.pathname, source).program.body, names = ['clockFrame', 'paintClock', 'playAtZero', 'showChoice', 'finish'];
const functions = program.filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end));
const code = transformSync(file.pathname, functions.join('\n')).code;
const soft: any = new Proxy(function () {}, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : soft, set: () => true, apply: () => undefined });
let now = 0;
beforeEach(() => { now = 1_000; vi.spyOn(performance, 'now').mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); });

/** A match in the middle: the player's clock runs, and `runs` is false while a dialog, the Bot or an animation has the board. */
function match(preset: SpeedPreset, fen = '7k/8/8/8/8/8/P7/K7 w - - 0 1') {
  const game = new Game('RNBQKBNR'); game.load(game.context.fromFen(fen));
  const clock = new SoloClock({ ...newClock(preset)!, started: true }), draft = new DraftTurn(game);
  const known: Record<string, any> = {
    game, clock, draft, choice: [], promoting: [], runs: true, ended: false, thinking: false, liveGame: true, onlineActive: false, gauntletActive: false,
    arrangement: undefined, wasLow: false, tockAt: -1, clockSavedAt: 0, clockNode: null, zeroStep: false, playingAction: null, player: 0, last: '', lastActions: [], text,
    atZero, clockFace, clockWords, performance, saveBlocked: () => false, bothPlayed: () => true, firstMatch: () => false, freeText: () => '',
    timeOut: vi.fn(() => { known.ended = true; }), reply: vi.fn(() => { known.thinking = true; }), showGameMessage: vi.fn(), showResult: vi.fn(), save: vi.fn(),
    cue: vi.fn(), pulse: vi.fn(), clearChoice() { known.choice = []; },
    stage: vi.fn((move: Move) => { known.promoting = []; draft.stage(move); }), bite: vi.fn((from: number, to: number) => draft.bite(from, to)),
  };
  known.clockRuns = () => known.runs && !known.ended && !known.thinking;
  const scope = new Proxy(known, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
  });
  const run = new Function('page', `with (page) { ${code}; return { clockFrame, showChoice, finish }; }`)(scope);
  /** Real frames each 100 ms for `ms`. */
  const wait = (ms: number) => { for (const end = now + ms; now < end;) { now = Math.min(end, now + 100); run.clockFrame(); } };
  run.clockFrame();
  return { at: known, game, clock, draft, wait, frame: run.clockFrame as () => void, choose: run.showChoice as (square: number, options: Move[]) => void, finish: run.finish as () => void };
}

it('at zero the move on the board is played once, the page says so, and the next turn is full', () => {
  const m = match('turn15'); m.draft.stage(m.draft.at(sq('a2'), sq('a4'))[0]);
  m.wait(14_900); expect(m.game.history).toHaveLength(0);
  m.wait(200);
  expect(m.game.history).toHaveLength(1); expect(m.game.pos.turn).toBe(1); expect(m.at.reply).toHaveBeenCalledTimes(1);
  expect(m.at.showGameMessage).toHaveBeenCalledExactlyOnceWith('Time! Your turn ended.', { quiet: true });
  expect(m.clock.leftAt(now)).toBe(15_000); m.wait(5_000);
  expect(m.at.timeOut).not.toHaveBeenCalled(); expect(m.game.history).toHaveLength(1);
});
it('where the scroll shows the clocks it says "Time is up" itself, and the line is only for listeners', () => {
  const m = match('turn15'); m.at.announce = vi.fn(); m.at.clockNode = { dataset: {}, closest: () => ({}), querySelector: () => ({ textContent: '', replaceChildren() {} }) };
  m.draft.stage(m.draft.at(sq('a2'), sq('a4'))[0]); m.wait(15_100);
  expect(m.game.history).toHaveLength(1); expect(m.at.showGameMessage).not.toHaveBeenCalled(); expect(m.at.announce).toHaveBeenLastCalledWith('Time! Your turn ended.'); // after "Turn ended.": the last line is the one that is read
});
it('with nothing on the board the match is lost one second after zero, and a move in that second is in time', () => {
  const lost = match('turn15'); lost.wait(15_900); expect(lost.at.timeOut).not.toHaveBeenCalled();
  lost.wait(200); expect(lost.at.timeOut).toHaveBeenCalledTimes(1); expect(lost.game.history).toHaveLength(0);
  const late = match('turn15'); late.wait(15_500); late.draft.stage(late.draft.at(sq('a2'), sq('a3'))[0]); late.wait(100);
  expect(late.game.history).toHaveLength(1); expect(late.at.timeOut).not.toHaveBeenCalled();
});
it('where the sword hangs a quick turn counts from the first turn on, and the time of the match waits for both first turns', () => {
  const first = (sword: boolean) => { const m = match('turn15'), clock = new SoloClock(newClock('turn15', 'fast')!); m.at.clock = clock; m.at.bothPlayed = () => false; m.at.swordAsked = () => sword; return { ...m, clock }; };
  const free = first(false); free.wait(20_000); expect(free.clock.leftAt(now)).toBe(15_000); expect(free.at.timeOut).not.toHaveBeenCalled();
  const runs = first(true); runs.draft.stage(runs.draft.at(sq('a2'), sq('a4'))[0]); runs.wait(15_100); expect(runs.game.history).toHaveLength(1); expect(runs.clock.whole!.leftAt(now)).toBe(180_000);
});
it('with both times on, the match time warns and rings as it does alone when it runs out first', () => {
  const m = match('turn15'), both = new SoloClock({ ...newClock('turn15')!, started: true, whole: { ...newClock('standard')!, leftMs: 8_000, started: true } }); m.at.clock = both;
  m.wait(100); expect(m.at.pulse).toHaveBeenCalledExactlyOnceWith('warn');
  m.wait(7_950); m.at.runs = false; m.wait(100); expect(both.whole!.leftAt(now)).toBeLessThanOrEqual(0); // his move takes the board just before zero
  expect(m.at.cue.mock.calls.filter(([name]: [string]) => name === 'timeUp')).toHaveLength(1);
});
it('a page that stands still past zero still plays the move, and End turn there is never a loss', () => {
  const slow = match('turn30'); slow.wait(29_800); slow.draft.stage(slow.draft.at(sq('a2'), sq('a3'))[0]);
  now += 4_000; slow.frame(); expect(slow.game.history).toHaveLength(1); expect(slow.at.timeOut).not.toHaveBeenCalled();
  const press = match('turn30'); press.wait(29_800); press.draft.stage(press.draft.at(sq('a2'), sq('a3'))[0]);
  now += 4_000; press.finish(); expect(press.game.history).toHaveLength(1); expect(press.at.timeOut).not.toHaveBeenCalled();
});
it('nothing happens at zero while a dialog, the Guide or an animation has the board', () => {
  const m = match('turn15'); m.wait(15_100); m.at.runs = false; m.wait(60_000);
  expect(m.at.timeOut).not.toHaveBeenCalled(); expect(m.game.history).toHaveLength(0);
  m.at.runs = true; m.wait(1_100); expect(m.at.timeOut).toHaveBeenCalledTimes(1);
});
it('a chain that must go on is brought to its end before the turn ends', () => {
  const m = match('turn15', '7k/8/8/r7/1p6/S7/8/K7 w - - 0 1'); m.draft.bite(sq('a3'), sq('b4')); m.wait(15_300);
  expect(m.at.bite.mock.calls).toEqual([[sq('a3'), sq('a5')]]);
  expect(m.game.history).toHaveLength(1); expect(m.game.history[0].move.captures).toEqual([sq('b4'), sq('a5')]); expect(m.at.timeOut).not.toHaveBeenCalled();
});
it('an open promotion becomes a Queen, and an open choice is made', () => {
  const pawn = match('turn15', '7k/P7/8/8/8/8/8/K7 w - - 0 1'); pawn.at.promoting = pawn.draft.at(sq('a7'), sq('a8')); pawn.wait(15_300);
  expect(pawn.game.history[0].move.promo).toBe(Q); expect(pawn.at.timeOut).not.toHaveBeenCalled();
  const ogre = match('turn15', '7k/8/8/4p3/3O4/8/8/K7 w - - 0 1'); ogre.at.choice = ogre.draft.at(sq('d4'), sq('e5')); ogre.wait(15_300);
  expect(ogre.game.history[0].move.captures).toEqual([sq('e5')]);
});
it('the promotion sheet shows the time left from its first moment, because on a phone it lies over the clock', () => {
  const m = match('turn15', '7k/P7/8/8/8/8/8/K7 w - - 0 1'), showTime = vi.fn();
  m.at.clockNode = { dataset: {}, querySelector: () => ({ textContent: '' }) }; m.at.gameHelp = { openPromotion: vi.fn(), showTime, close() {} };
  m.wait(3_000); showTime.mockClear();
  m.choose(sq('a8'), m.draft.at(sq('a7'), sq('a8')));
  expect(m.at.gameHelp.openPromotion).toHaveBeenCalledTimes(1); expect(showTime.mock.calls).toEqual([['0:12', false]]);
  m.wait(8_000); expect(showTime).toHaveBeenLastCalledWith('0:04', true);
});
it('a promotion opened at the end of the last second still becomes a Queen: to close its sheet draws the page first', () => {
  const m = match('turn15', '7k/P7/8/8/8/8/8/K7 w - - 0 1');
  m.at.gameHelp = { close() { if (!m.at.promoting.length) return; m.at.promoting = []; m.frame(); } }; // the sheet's own cancel calls update()
  m.wait(15_900); m.at.promoting = m.draft.at(sq('a7'), sq('a8')); m.wait(400);
  expect(m.at.timeOut).not.toHaveBeenCalled(); expect(m.game.history[0].move.promo).toBe(Q); expect(m.game.history).toHaveLength(1);
});
it('a move that ends the match shows its result, with no line over it', () => {
  const m = match('turn15', '7k/8/6K1/8/8/8/8/R7 w - - 0 1'); m.draft.stage(m.draft.at(sq('a1'), sq('a8'))[0]); m.wait(15_200);
  expect(m.game.status).toBe('checkmate'); expect(m.at.showResult).toHaveBeenCalledTimes(1); expect(m.at.showGameMessage).not.toHaveBeenCalled();
});
it('the last five seconds knock once each, and zero rings once', () => {
  const m = match('turn15'), heard = () => m.at.cue.mock.calls.map(([name]: [string]) => name);
  m.wait(9_900); expect(heard()).toEqual([]);
  m.wait(2_500); expect(heard()).toEqual(['tock', 'tock', 'tock']);
  m.at.runs = false; m.wait(2_000); m.at.runs = true; // a dialog in the middle of a second
  m.wait(2_500); expect(heard()).toEqual(['tock', 'tock', 'tock', 'tock', 'tock']);
  m.wait(900); expect(heard().filter((name: string) => name === 'timeUp')).toHaveLength(1);
});
it('a match that is over rings no bell on Home, and the bell of a quick turn waits for the board', () => {
  const m = match('turn15'), bells = () => m.at.cue.mock.calls.filter(([name]: [string]) => name === 'timeUp').length;
  m.wait(14_950); now += 60; m.at.runs = false; m.frame(); expect(bells()).toBe(0);
  m.at.runs = true; m.frame(); expect(bells()).toBe(1);
  const over = match('fast'); over.at.liveGame = false; over.wait(200_000); // Home puts `ended` back while the clock of the lost match stands
  expect(over.at.cue.mock.calls.map(([name]: [string]) => name)).not.toContain('timeUp');
});
it('the last five seconds give one light touch in each turn', () => {
  const m = match('turn15'); m.wait(9_900); expect(m.at.cue).not.toHaveBeenCalled(); m.wait(3_000);
  expect(m.at.pulse.mock.calls).toEqual([['light']]);
});
it('the clock for the whole match keeps its rule: zero is a loss, also with a move on the board', () => {
  const m = match('fast'); m.draft.stage(m.draft.at(sq('a2'), sq('a3'))[0]); m.wait(180_900); expect(m.at.timeOut).not.toHaveBeenCalled();
  m.wait(200); expect(m.at.timeOut).toHaveBeenCalledTimes(1); expect(m.game.history).toHaveLength(0);
});

it('a painted promotion uses the running turn clock, pauses behind other dialogs and promotes exactly once', () => {
  const m = match('turn15', '7k/P7/8/8/8/8/8/K7 w - - 0 1');
  let ruleOpen = false;
  Object.assign(m.at, {
    fault: null, boardReplay: { running: false }, enteredAt: now, shown: null, shell: { route: { place: 'game' } }, screen: { isConnected: true },
    document: { hidden: false, querySelector: (selector: string) => ruleOpen || (m.at.promoting.length && selector === 'dialog[open]') },
    gameHelp: { openPromotion() {}, showTime() {}, close() { m.at.promoting = []; } },
  });
  // Exercise the actual gate, including the DOM check which the other clock tests replace with a switch.
  const gate = source.match(/const clockRuns = ([^;]+);/)![1];
  m.at.clockRuns = new Function('page', `with (page) { return ${gate}; }`)(m.at);
  m.choose(sq('a8'), m.draft.at(sq('a7'), sq('a8')));
  m.wait(5_000);
  expect(m.clock.leftAt(now)).toBe(10_000);
  ruleOpen = true; m.frame(); m.wait(20_000);
  expect(m.clock.leftAt(now)).toBe(10_000);
  ruleOpen = false; m.frame(); m.wait(15_000);
  expect(m.at.timeOut).not.toHaveBeenCalled();
  expect(m.at.stage).toHaveBeenCalledTimes(1);
  expect(m.game.history).toHaveLength(1);
  expect(m.game.history[0].move.promo).toBe(Q);
});
