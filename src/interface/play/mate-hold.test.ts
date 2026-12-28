import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { readSave } from '../../screen/save';
import { memoryStorage } from '../people/fake-server';
import { countGame, loadProgress, secondTry } from './progress';
import { crownEarned } from './crowns/result';
import { crownAt, crownsWon } from './crowns/road';
import { clearResult, markedResult, markResult } from './result-mark';
import { countRival, rivalEnding, rivalRecord } from './rivals';
import { gameType, readStored, rulesOf, SaveWriter, snapshot } from './saved';
import { keepMatch, keptMatches } from './shelf/matches';
import { kingLabel } from './texts';
import { DraftTurn } from './turn';

const filename = new URL(process.env.KINGDOWN_MATE_HOLD_SOURCE ?? './main.ts', import.meta.url);
const source = readFileSync(filename, 'utf8');
const declarations = parseSync(filename.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['finish', 'rushBoard', 'rememberSoloResult', 'keepPast', 'pauseLocalGame',
    'showResult', 'recordFinishedMatch', 'battleSkip', 'concede', 'normalBotMatch', 'fallen', 'spokenResult', 'whyResult', 'resultLine', 'resultLight', 'holdMate', 'armResult', 'reply', 'setMotion', 'readerModel'].includes(node.id?.name ?? ''));
// Run the play screen's real solo result sequence with stub collaborators and fake timers.
const page = transformSync(filename.pathname, declarations.map(node => source.slice(node.start, node.end)).join('\n')).code;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function screen({ reduce = false, hidden = false, taken = false, start = true, checkShown = false, storeResult = false } = {}) {
  vi.useFakeTimers();
  const noop = () => {}, effect = () => ({ cancel: noop, finish: noop }), motion = { reduce };
  const play = vi.fn(() => new Promise<void>(() => {})), closeIn = vi.fn(effect);
  const narrator: Record<string, { textContent?: string; remove(): void }> = {
    '.play-narrator .play-title': { textContent: 'Check.', remove: noop }, '.play-narrator .play-step': { remove: vi.fn() } };
  const listeners = new Set<() => void>(), skips: unknown[] = [];
  const document = {
    hidden,
    addEventListener: (_: string, run: () => void, { signal }: { signal: AbortSignal }) => { listeners.add(run); signal.addEventListener('abort', () => listeners.delete(run)); },
  };
  const game = {
    status: start ? 'checkmate' : 'playing', pos: { board: [], turn: 1, ply: 0 }, history: [], legal: [], context: { positionKey: () => '' },
    play() { game.status = 'checkmate'; game.pos = { board: [], turn: 0, ply: 1 }; },
  };
  const scope: Record<string, unknown> = {
    saveBlocked: () => false, quietLine: () => undefined, gauntletActive: false, gauntletRun: null, gauntletSkill: null, gauntletBoss: null, gauntletPrompt: null,
    gameHelp: undefined, spotlightIdle: () => false, closeStaleDialogs: noop, countGame: noop, secondTry: () => false, gameType: noop, stopGameTime: noop, ended: false, thinking: false, liveGame: true, reading: 'normal', shown: null,
    trySpotlight: null, isTryScene: () => false, toFen: () => '',
    drama: { ended: noop, thinking: noop, replied: noop },
    game, scroll: undefined, onlineActive: false, mercyMate: () => '', cpu: () => 1, text: { win: 'You win', loss: 'You lose' },
    board: { skip: noop, setPosition: noop, play, setMotion: noop }, detail: { querySelector: (selector: string) => narrator[selector] ?? null },
    findKing: () => taken ? -1 : 60, kingSquare: () => 60,
    button: () => { const skip = { classList: { add: noop }, addEventListener: noop, focus: noop, remove: noop, setAttribute: noop }; skips.push(skip); return skip; },
    screen: { append: vi.fn(), dataset: {}, isConnected: false }, boardBox: { append: vi.fn(), style: { setProperty: noop } },
    checkShown, cue: vi.fn(), pulse: noop, riseNarrator: noop, hold: noop, ease: { lin: (t: number) => t, out2: (t: number) => t }, shake: effect, burst: effect, boardStyle: 'paper', at: noop, tween: effect,
    later: (ms: number, run: () => void) => { const timer = setTimeout(run, ms); return { cancel: () => clearTimeout(timer), finish: noop }; },
    cells: Array.from({ length: 64 }, () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 80 }) })),
    closeIn, reducedMotion: () => motion.reduce, document, AbortController,
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms), clearTimeout: (timer: number) => clearTimeout(timer),
    update: noop, focusResult: noop, announce: noop, replyText: () => '', endResult: undefined, mateHold: undefined, drawMarks: noop,
    // The computer's mating reply: its playback waits for frames (a hidden page gives none).
    generation: 1, engine: { think: async () => ({ move: { from: 0, to: 8 } }) }, gameBotOptions: () => ({}), pacedReplies: () => false, performance: { now: () => 0 }, gauntletPolicy: undefined, legalBotMove: (_game: unknown, move: unknown) => move, SKILLS: [{}], gameLevel: 0, resigned: null, crown: undefined, crownTurn: () => null, battleAt: () => undefined, crownOffer: () => null, resultReason: () => null, why: { identity: undefined, reason: null },
    calm: () => true, pieceView: 'figures', save: noop, turnText: () => '', turnActions: () => [], effectEndLines: () => [], sentence: () => '', cards: () => [],
    animate: () => new Promise<void>(() => {}), endReply: null, playingAction: null, inspected: null, acting: '', fault: null, player: 0, DraftTurn: class {}, lastReplySteps: () => [], passTurn: noop, holdCoach: noop, coach: null,
    // Motion settings: the system setting follows the same switch as the app setting here.
    matchMedia: () => ({ matches: motion.reduce }), setInterfaceMotion: noop, setFxMotion: noop, homeView: undefined, motion: 'normal', boardReplay: { cancel: noop },
  };
  runInNewContext(page, scope, { filename: filename.pathname });
  if (!storeResult) scope.rememberSoloResult = vi.fn();
  if (start) (scope.showResult as () => void)();
  const hide = () => { document.hidden = true; listeners.forEach(run => run()); };
  return { scope, narrator, play, closeIn, motion, hide, skips, listeners, card: () => scope.reading === 'result' };
}

interface Model { title: string; primary: string[]; secondary: string[] }
/** The collaborators of the reading area: white gives mate with the Rook on a8. */
const model = ({ ended, length, canFinish }: { ended: unknown; length: number; canFinish: boolean }) => ({
  trySpotlight: null, rivalName: () => 'Shadow King', onTable: () => false,
  ended, thinking: false, arrangement: undefined, choice: [], playingAction: null, notice: '', selected: null, inspected: null, shown: null, form: 'tall', onlineActive: false, last: 'Your Rook moves from a3 to a8.',
  draft: { length, canFinish, steps: [], position: { board: [] }, armed: null }, armedResource: () => undefined, controls: { help: { textContent: '' } }, writer: { blocked: false, warning: '' },
  checkLines: () => ({ mine: false, lines: ['Check: your Rook on a8 attacks Bot’s King on h8.'] }), turnState: () => 'Your turn.', freeText: () => '', stepLines: () => ['Your Rook moves from a3 to a8.'],
  line: (_: string, words: string) => words, text: { win: 'You win', loss: 'You lose', finish: 'End turn', ready: 'Your turn.' },
});

it('sounds the horn on a quick End turn only if the staged move has not sounded it', () => {
  expect(screen({ checkShown: true }).scope.cue).not.toHaveBeenCalled();
  const quick = screen().scope.cue;
  expect(quick).toHaveBeenCalledExactlyOnceWith('giveCheck', expect.any(Object));
  const { scope } = screen({ start: false }), cue = scope.cue as ReturnType<typeof vi.fn>;
  (scope.game as { pos: { turn: number } }).pos.turn = 0; // your own king
  (scope.holdMate as (square: number, then: () => void) => void)(60, () => {});
  expect(cue).toHaveBeenCalledExactlyOnceWith('check', expect.any(Object));
  expect(screen({ reduce: true }).scope.cue).not.toHaveBeenCalled();
});

it('the end of a game cuts only a move that still runs: the last one who is captured ends his fall', () => {
  for (const running of [null, {}]) {
    const { scope } = screen({ start: false }), skip = vi.fn(), setPosition = vi.fn();
    Object.assign(scope.board as object, { skip, setPosition }); Object.assign(scope.game as object, { status: 'checkmate' }); scope.playingAction = running;
    (scope.showResult as () => void)();
    expect(skip).toHaveBeenCalledTimes(running ? 1 : 0); expect(setPosition).toHaveBeenCalledOnce();
  }
});

it('never starts the solo result for an exercise, a link, or a continued try game', () => {
  for (const mode of [{ gauntletActive: true }, { trySpotlight: {} }, { isTryScene: () => true }, { onlineActive: true }]) {
    const { scope } = screen({ start: false });
    Object.assign(scope, mode);
    Object.assign(scope.game as object, { status: 'checkmate' });
    (scope.showResult as () => void)();
    expect(scope.rememberSoloResult).not.toHaveBeenCalled();
  }
});

it('keeps the king marked on the first camera frame when End turn beats the staged check', () => {
  const { scope, hide, card } = screen({ start: false });
  const mark = vi.fn(), showGuides = vi.fn();
  Object.assign(scope.game as object, { status: 'checkmate', rules: { kings: [null, null] } });
  Object.assign(scope.board as object, { mark });
  Object.assign(scope.screen as object, { isConnected: true });
  Object.assign(scope, {
    boardStyle: 'paper', stateMarks: () => ({ threats: [] }), lastKings: () => ({}), survivors: () => [],
    showGuides, showMate: () => vi.fn(), afterLayout: vi.fn(), requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
  });
  (scope.showResult as () => void)();
  expect(mark).not.toHaveBeenCalled();
  vi.advanceTimersByTime(16);
  expect(showGuides).toHaveBeenCalledWith(scope.boardBox, 0, null);
  expect(mark).toHaveBeenCalledExactlyOnceWith({ threats: [], check: 60, rings: [], paths: [], steps: [] });
  hide();
  expect(card()).toBe(true);
});

it('holds a checkmate 280 ms with the threat lines and one beat on the mated king, then the fall; the card comes even if the fall never ends', () => {
  const { scope, play, closeIn, card } = screen();
  expect(scope.rememberSoloResult).toHaveBeenCalledOnce();
  expect(scope.mateHold).toBeDefined();
  expect(closeIn).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(279);
  expect(play).not.toHaveBeenCalled();
  expect(card()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(play).toHaveBeenCalledWith({ kind: 'fall', square: 60 });
  expect(scope.mateHold).toBeUndefined();
  vi.advanceTimersByTime(2719);
  expect(card()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(card()).toBe(true);
  expect(scope.rememberSoloResult).toHaveBeenCalledOnce();
});

it('waits half as long when the player saw the threat lines before End turn', () => {
  const { play } = screen({ checkShown: true });
  vi.advanceTimersByTime(139);
  expect(play).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(play).toHaveBeenCalledWith({ kind: 'fall', square: 60 });
});

it('reduced motion: no beat, a plain 300 ms pause with the lines, then the King lies down at once and the card comes', () => {
  const { scope, play, closeIn, card } = screen({ reduce: true });
  expect(closeIn).not.toHaveBeenCalled();
  expect(scope.mateHold).toBeDefined();
  vi.advanceTimersByTime(299);
  expect(card()).toBe(false);
  expect(play).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(play).toHaveBeenCalledWith({ kind: 'fall', square: 60 });
  expect(card()).toBe(true);
});

it('a hidden page shows the card at once; a taken king keeps its own moment with no hold', async () => {
  expect(screen({ hidden: true }).card()).toBe(true);
  const taken = screen({ taken: true });
  expect(taken.closeIn).not.toHaveBeenCalled();
  expect(taken.scope.mateHold).toBeUndefined();
  await vi.advanceTimersByTimeAsync(900);
  expect(taken.card()).toBe(true);
});

it('a Skip confirmation is valid only while the same battle is live', async () => {
  const { scope } = screen({ start: false });
  const skip = { classList: { add: vi.fn() }, setAttribute: vi.fn(), append: vi.fn() };
  const start = vi.fn(), show = vi.fn(), close = vi.fn();
  let press!: () => void, confirm!: () => void;
  Object.assign(scope, {
    button: (_name: string, options: { onPress: () => void }) => { press = options.onPress; return skip; },
    question: (options: { onConfirm: () => void }) => { confirm = options.onConfirm; return {}; },
    showDecision: show, closeStaleDialogs: close, tableMark: vi.fn(), starting: false,
    startOver: (_source: unknown, run: () => void) => run(), wholeArmy: start,
    battleAt: () => true, draft: { length: 1 },
  });
  (scope.battleSkip as () => void)();
  press();
  expect(show).toHaveBeenCalledOnce();
  void (scope.reply as () => Promise<void>)();
  await vi.advanceTimersByTimeAsync(10);
  expect(close).toHaveBeenCalledOnce();
  confirm(); press();
  expect(start).not.toHaveBeenCalled();
  expect(show).toHaveBeenCalledOnce();
  Object.assign(scope, { liveGame: true, game: {} });
  confirm();
  expect(start).not.toHaveBeenCalled();
});

it.each(['player', 'Bot'])('a stale tab cannot credit a second %s ending', async side => {
  const count = vi.fn(), result = vi.fn();
  for (const stale of [false, true]) {
    const { scope } = screen({ start: false });
    let blocked = false;
    Object.assign(scope, {
      countGame: count, rememberSoloResult: result, saveBlocked: () => blocked,
      save: () => { blocked = stale; return !stale; },
    });
    if (side === 'Bot') {
      void (scope.reply as () => Promise<void>)();
      await vi.advanceTimersByTimeAsync(3100);
    } else {
      (scope.save as () => boolean)();
      (scope.recordFinishedMatch as () => void)();
    }
  }
  expect(count).toHaveBeenCalledOnce();
  expect(result).toHaveBeenCalledOnce();
});

it('counts a game played in memory when storage fails without a competing tab', () => {
  const { scope } = screen({ start: false });
  const count = vi.fn();
  Object.assign(scope, { countGame: count, save: () => false, draft: { length: 0 } });
  Object.assign(scope.engine as object, { cancel: vi.fn() });
  expect((scope.concede as (onTime: boolean) => boolean)(false)).toBe(true);
  expect(count).toHaveBeenCalledOnce();
});

it.each(['stay', 'leave', 'exercise'].flatMap(action => [false, true].map(crown => ({ action, crown }))))(
  'counts only a match at End turn while the mating move is still playing ($action, crown $crown)', async ({ action, crown }) => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  const { scope, card } = screen({ start: false, storeResult: true });
  const game = crown
    ? new Game('RNBQKBNR', rulesOf('powers', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }], [[], []]))
    : new Game(undefined, rulesOf('pieces', [null, null], [[], []]));
  if (crown) expect(game.playLan(['e2-e4', 'e7-e5', 'Qd1-h5', 'Nb8-c6', 'Bf1-c4', 'Ng8-f6'])).toBe(6);
  else game.load(game.context.fromFen('7k/8/6K1/8/8/8/8/R7 w - - 0 1'));
  const award = vi.fn(crownEarned);
  const draft = new DraftTurn(game), writer = new SaveWriter(vi.fn()), name = kingLabel(game.rules.kings[1]?.king, 1);
  const save = vi.fn((step: boolean) => writer.game(snapshot(draft), { skill: 'casual', coords: true, sound: false, pace: 'normal' }, step));
  const credit = () => ({ games: loadProgress().games, wins: rivalRecord(name)?.you ?? 0, past: keptMatches().matches.map(m => m.end) });
  let land!: () => void;
  draft.stage(draft.at(parseSq(crown ? 'h5' : 'a1'), parseSq(crown ? 'f7' : 'a8'))[0]);
  Object.assign(scope.board as object, { rush: () => true });
  const ended = vi.fn(), offer = vi.fn();
  Object.assign(scope.drama as object, { committed: vi.fn(), ended });
  Object.assign(scope, {
    game, draft, writer, save, saveBlocked: () => writer.blocked, enteredAt: 0, clock: null, arrangement: undefined, choice: [],
    playingAction: draft.steps[0], lastPlay: new Promise<void>(resolve => { land = resolve; }),
    freeText: () => '', clearChoice: vi.fn(), firstMatch: () => false, matchIsNew: undefined,
    countGame, gameType, secondTry, snapshot, markResult, timedOutGame: false, rivalEnding, rivalName: () => name,
    countRival, readSave, keepMatch, playedOptions: {}, crownEarned: award, countOffer: offer, isTryScene: () => action === 'exercise',
  });
  writer.replace(); save(true);
  expect(readStored().kind).toBe('resume');
  expect(credit()).toEqual({ games: 0, wins: 0, past: [] });
  const done = (scope.finish as () => Promise<void>)();
  expect(game.status).toBe('checkmate');
  if (action === 'exercise') {
    scope.generation = 2; land(); await done;
    expect(credit()).toEqual({ games: 0, wins: 0, past: [] });
    expect(award).not.toHaveBeenCalled();
    expect(offer).not.toHaveBeenCalled();
    return;
  }
  expect(readStored().kind).toBe('finished');
  expect(card()).toBe(false);
  const reload = markedResult(readStored())!;
  const pending = { ...credit(), marked: reload.game.status, live: scope.liveGame };
  expect(crownAt(reload.finished.at)?.king).toBe(crown ? 'Shadow' : undefined);
  if (action === 'leave') {
    clearResult(); (scope.pauseLocalGame as () => void)(); scope.generation = 2;
  }
  land(); await done; await vi.advanceTimersByTimeAsync(3000);
  const won = { games: 1, wins: 1, past: ['won'] };
  expect(offer).toHaveBeenCalledOnce();
  expect(ended).toHaveBeenCalledTimes(Number(action === 'stay'));
  expect(award).toHaveBeenCalledOnce();
  expect(crownsWon().map(w => w.king)).toEqual(crown ? ['Shadow'] : []);
  expect({ pending, final: credit() }).toEqual({ pending: { ...won, marked: 'checkmate', live: false }, final: won });
  expect(card()).toBe(action === 'stay');
  expect(markedResult(readStored())?.game.status).toBe(action === 'stay' ? 'checkmate' : undefined);
  expect(save).toHaveBeenCalledTimes(2); // Staging and End turn. Leaving cannot rewrite the finished save.
});

it('records a mating reply once even if Back interrupts its playback', async () => {
  for (const leave of [false, true]) {
    const { scope, card } = screen({ start: false });
    const count = vi.fn(), save = vi.fn();
    Object.assign(scope, { countGame: count, save });
    void (scope.reply as () => Promise<void>)();
    await vi.advanceTimersByTimeAsync(10);
    expect(card()).toBe(false);
    expect(save).toHaveBeenCalledBefore(count);
    expect(scope.rememberSoloResult).toHaveBeenCalledOnce();
    expect(scope.liveGame).toBe(false);
    (scope.concede as (onTime: boolean) => void)(false); // a confirmation opened before the Bot moved
    expect(scope.resigned).toBeNull();
    if (leave) Object.assign(scope, { generation: 2, endReply: null });
    await vi.advanceTimersByTimeAsync(3000);
    expect(card()).toBe(!leave);
    expect(count).toHaveBeenCalledOnce();
    expect(scope.rememberSoloResult).toHaveBeenCalledOnce();
  }
});

/** Install the page's real Resign confirmation with a stand-in for the dialog element. */
function gauntletScreen() {
  const { scope, card } = screen({ start: false });
  const ended = vi.fn();
  Object.assign(scope, {
    gauntletActive: true, gauntletRun: { ended }, controls: { finish: {} }, draft: { length: 0 },
  });
  Object.assign(scope.engine as object, { cancel: vi.fn() });
  expect(source).toMatch(/^  resignDialog = confirmDialog\(\{.*onConfirm: giveUp \}\);$/m);
  runInNewContext(`${source.match(/^function giveUp\(\) \{[\s\S]*?^\}/m)![0]}\nthis.confirm = giveUp;`, scope);
  return { scope, card, ended, confirm: (scope as unknown as { confirm(): void }).confirm };
}

it.each([10, 3010])('ignores a late Gauntlet resignation %i ms after a mating reply', async ms => {
  const { scope, ended, confirm, card } = gauntletScreen();
  void (scope.reply as () => Promise<void>)();
  await vi.advanceTimersByTimeAsync(ms);
  expect(card()).toBe(ms > 3000);
  confirm();
  expect(scope.resigned).toBeNull();
  expect(ended).toHaveBeenCalledTimes(card() ? 1 : 0);
  await vi.advanceTimersByTimeAsync(3100);
  expect(card()).toBe(true);
  expect(ended).toHaveBeenCalledExactlyOnceWith('loss');
  expect(scope.rememberSoloResult).not.toHaveBeenCalled();
});

it('counts an accepted Gauntlet resignation just once', () => {
  const { scope, ended, confirm } = gauntletScreen();
  confirm(); confirm();
  expect(scope.resigned).toBe(0);
  expect(ended).toHaveBeenCalledExactlyOnceWith('loss');
});

it('the 3 s hard end starts when the bot mates, not when its playback ends', async () => {
  const { scope, card, listeners } = screen({ start: false });
  void (scope.reply as () => Promise<void>)();
  await vi.advanceTimersByTimeAsync(2999);
  expect(card()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(card()).toBe(true);
  vi.runAllTimers();
  expect([vi.getTimerCount(), listeners.size]).toEqual([0, 0]);
});

it('a page that becomes hidden during the mating playback shows the card at once', async () => {
  const { scope, card, hide } = screen({ start: false });
  void (scope.reply as () => Promise<void>)();
  await vi.advanceTimersByTimeAsync(100);
  expect(card()).toBe(false);
  hide();
  expect(card()).toBe(true);
});

it('the Skip surface covers the board only, so Menu and Back to home stay free during the hold', () => {
  const { scope, skips } = screen();
  expect((scope.boardBox as { append: ReturnType<typeof vi.fn> }).append).toHaveBeenCalledWith(skips[0]);
  expect((scope.screen as { append: ReturnType<typeof vi.fn> }).append).not.toHaveBeenCalled();
});

it('reduced motion turned on during the hold ends the hold, lays the King down at once and shows the card', () => {
  const { scope, motion, card, play } = screen();
  vi.advanceTimersByTime(100);
  motion.reduce = true;
  (scope.setMotion as () => void)();
  expect(play).toHaveBeenCalledWith({ kind: 'fall', square: 60 });
  expect(card()).toBe(true);
});

it('a mate that the player confirms ends the instruction: the words say Checkmate alone, also after a redraw (a turned phone)', () => {
  const { scope, narrator } = screen();
  expect(narrator['.play-narrator .play-title'].textContent).toBe('Checkmate.');
  expect(narrator['.play-narrator .play-step'].remove).toHaveBeenCalledOnce();
  Object.assign(scope, model({ ended: scope.ended, canFinish: true, length: 0 }));
  const { title, primary, secondary } = (scope.readerModel as () => Model)();
  expect([title, primary, secondary].flat()).toEqual(['Checkmate.']);
});

it('an online mate hold says Checkmate, not that the opponent thinks', () => {
  const { scope } = screen();
  Object.assign(scope, model({ ended: true, canFinish: true, length: 0 }), { thinking: true, onlineActive: true, gameWords: (words: string) => words, sentences: () => [], playedCard: () => undefined });
  const { title, primary, secondary } = (scope.readerModel as () => Model)();
  expect([title, primary, secondary].flat()).toEqual(['Checkmate.']);
});
it('a mate that still needs End turn keeps its instruction', () => {
  const { scope } = screen({ start: false });
  Object.assign(scope, model({ ended: false, canFinish: true, length: 1 }));
  const { title, primary } = (scope.readerModel as () => Model)();
  expect([title, ...primary]).toEqual(['Check.', 'End turn, or undo.']);
});
