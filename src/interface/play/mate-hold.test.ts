import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';

const filename = new URL(process.env.KINGDOWN_MATE_HOLD_SOURCE ?? './main.ts', import.meta.url);
const source = readFileSync(filename, 'utf8');
const declarations = parseSync(filename.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['showResult', 'normalBotMatch', 'fallen', 'spokenResult', 'whyResult', 'resultLine', 'resultLight', 'holdMate', 'armResult', 'reply', 'setMotion', 'readerModel'].includes(node.id?.name ?? ''));
// Run the play screen's real solo result sequence with stub collaborators and fake timers.
const page = transformSync(filename.pathname, declarations.map(node => source.slice(node.start, node.end)).join('\n')).code;
afterEach(() => { vi.useRealTimers(); });

function screen({ reduce = false, hidden = false, taken = false, start = true, checkShown = false } = {}) {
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
    gameHelp: undefined, spotlightIdle: () => false, closeStaleDialogs: noop, countGame: noop, secondTry: () => false, rememberSoloResult: vi.fn(), gameType: noop, stopGameTime: noop, ended: false, thinking: false, liveGame: true, reading: 'normal', shown: null,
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
    animate: () => new Promise<void>(() => {}), endReply: null, inspected: null, acting: '', fault: null, player: 0, DraftTurn: class {}, lastReplySteps: () => [], passTurn: noop, holdCoach: noop, coach: null,
    // Motion settings: the system setting follows the same switch as the app setting here.
    matchMedia: () => ({ matches: motion.reduce }), setInterfaceMotion: noop, setFxMotion: noop, homeView: undefined, motion: 'normal', boardReplay: { cancel: noop },
  };
  runInNewContext(page, scope, { filename: filename.pathname });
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
  expect(mark).toHaveBeenCalledExactlyOnceWith({ check: 60, rings: [], paths: [], steps: [] });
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
