/**
 * The Daily Puzzles on the game page. Home reads progress. Opening Daily loads this controller and the pack.
 *
 * The controller owns the run (`src/puzzles/daily-history.ts`) and its screens. The game page
 * owns the board: `host.play` opens a puzzle on it, and `turnDone` judges each turn that the player ends. The
 * Bot never thinks in a puzzle: a puzzle of two or three turns plays the Bot's reply from the puzzle's tree. A puzzle
 * never writes `kingdown.save`.
 *
 * A `?daily=1&set=<n>` link (n from 1 to 83) opens set n in memory, for a preview: it reads and writes no stored run.
 */
import { Game } from '../../game';
import { dailyNumber } from '../../puzzles/daily-calendar';
import { dailyHistory } from '../../puzzles/daily-history';
import {
  firstState, isComplete, recordMiss, recordSolve, setPuzzles, type DailyPuzzleState,
} from '../../puzzles/daily';
import { DAILY_SETS } from '../../puzzles/daily-sets';
import { SEASON_1_RESERVE, seasonPuzzle } from '../../puzzles/season-1';
import { finishLine } from '../../puzzles/finish-line';
import { countdownPrompt, judgeTurn, puzzleGame, solutionTurns } from '../../puzzles/play';
import type { TacticPuzzle } from '../../puzzles';
import { copyText } from '../../clipboard';
import { downloadBlob, WORDS_ONLY } from '../gauntlet/share';
import { goalPicture } from './goal-picture';
import { ownerWords } from '../gauntlet/view-types';
import { pulse, sound } from '../play/fx';
import { renderPuzzleChronicle, renderPuzzleHud, renderPuzzleNext, renderPuzzleStart, sealName, type ShareReport } from './screens';
import { watchDailyDate } from './day-change';
import { renderEarlierSets } from './earlier';
import { shareDailyResult } from './share';
import type { GauntletView } from '../gauntlet/view-types';
import { homeStands } from '../play/hall/asked';
import { paintedSheet } from '../play/hall/painted';
import { refuse, type TrapBoard } from './spring';
import { takeBack } from '../play/wrong-move';
import { judgeSleeping } from '../../puzzles/sleeping';
import type { Layers } from '../play/page/frame';
import { dailyCardRule } from './card-rule';
import { temptation } from '../play/shelf/temptation';

/** The game page side (main.ts). */
export interface PuzzleHost {
  trap?(): TrapBoard | undefined;
  /** Open a puzzle on the game screen. The narrator shows `prompt` while the player chooses. */
  play(round: { game: Game; prompt: string; cardRule?: string; boss: { title: string; tier: string; portrait: string } }): Promise<void>;
  /** A short message over the board. */
  notice(line: string): void;
  /**
   * The puzzle is solved: the board takes no more input, plays its win moment and cue, and the narrator shows `line`
   * (and `more` under it).
   */
  solved(line: string, more?: string): void;
  /** Shows the written answer on the board of the puzzle, with a slider: `turns` are the steps of the record after each turn. False: this window has no such page. */
  answer?(record: Game, turns: readonly number[]): boolean;
  /** Go to Home. The game page then calls `leave` when a puzzle was open. */
  home(): void;
  announce(line: string): void;
  /** The history of the browser, for a painted page behind the Daily (play/page/frame.ts). */
  layers?: Layers;
  /** Show the clip of a solved puzzle while its board still stands: `record` is the tempting wrong move, never the answer. False: there is no clip, and the picture of the result is shared. `instead`: the clip could not be made. */
  clip?(source: HTMLElement, record: Game, instead: () => void): boolean;
}

/** The calls of the game page into the run. */
export interface PuzzleRun {
  /** The player ended a turn on `game`. True: the run takes the turn, and the Bot does not reply. */
  turnDone(game: Game): boolean;
  moved(): void;
  ended(): void;
  leave(): void;
  /** The one way out of a puzzle: the Menu shows it. */
  readonly exit: { label: string; go(): void };
}

/** The links that open the Daily Puzzles, and the preview values of a set or one puzzle. */
const LINK_KEYS = ['daily', 'puzzles', 'set', 'puzzle', 'id', 'answer'];
/** The checkmate and its explanation stay in view before the result covers them. A press goes on at once. */
export const SOLVED_PAUSE_MS = 3000;

/** Practice and Daily share the same scene. It signals both the last frame and a skip with puzzle-fall. */
function afterLastSolve(reveal: () => void) {
  const screen = document.body.querySelector('.play-game');
  let pause: ReturnType<typeof setTimeout> | undefined;
  const finish = () => { cancel(); reveal(); };
  const look = () => { pause = setTimeout(finish, SOLVED_PAUSE_MS); screen?.addEventListener('click', finish, true); };
  function cancel() { clearTimeout(pause); screen?.removeEventListener('puzzle-fall', look); screen?.removeEventListener('click', finish, true); }
  // The full scene mounts, and marks the screen, on the next frame. Its skip button is there at once.
  if (screen && (screen.hasAttribute('data-finale') || screen.querySelector('.first-skip'))) screen.addEventListener('puzzle-fall', look, { once: true });
  else look();
  return cancel;
}

/** A `?daily=1` or `?puzzles=1` link. */
export const isPuzzleLink = (search: string): boolean => {
  const q = new URLSearchParams(search);
  return q.get('daily') === '1' || q.get('puzzles') === '1';
};

/** The set of a `?daily=1&set=<n>` link: 1 to the number of sets, with no lead zero. Null: no preview. */
export function previewSet(search: string): number | null {
  const value = new URLSearchParams(search).get('set') ?? '';
  if (!/^[1-9]\d*$/.test(value)) return null;
  const n = Number(value);
  return n <= DAILY_SETS.length ? n : null;
}

export interface PreviewTarget {
  set: number;
  index: 0 | 1 | 2;
  /** True when the link names one puzzle (`id=` or `puzzle=`): opens its board at once. */
  direct: boolean;
  /** Set for `?id=<slug>`: plays that single puzzle (including the reserve) and stays on its solved board. */
  single?: TacticPuzzle;
}

/** A preview target for testing: `?daily=1&id=<slug>`, `?daily=1&set=<n>&puzzle=<1..3>`, or `?daily=1&set=<n>`. */
export function previewTarget(search: string): PreviewTarget | null {
  const q = new URLSearchParams(search), id = q.get('id') ?? '';
  if (id) {
    const found = seasonPuzzle(id);
    if (found) {
      for (let s = 0; s < DAILY_SETS.length; s++) {
        const at = DAILY_SETS[s].indexOf(id);
        if (at >= 0) return { set: s + 1, index: at as 0 | 1 | 2, direct: true, single: found };
      }
      return { set: SEASON_1_RESERVE.day, index: (SEASON_1_RESERVE.seal - 1) as 0 | 1 | 2, direct: true, single: found };
    }
  }
  const set = previewSet(search);
  if (!set) return null;
  const p = q.get('puzzle') ?? '';
  if (/^[1-3]$/.test(p)) return { set, index: (Number(p) - 1) as 0 | 1 | 2, direct: true };
  return { set, index: 0, direct: false };
}

const previewState = (set: number, index: 0 | 1 | 2): DailyPuzzleState => ({
  ...firstState(), activeSetNumber: set, puzzleIndex: index, results: Array(index).fill('clean'),
});

/** The narrator line of a puzzle: its element and goal, in the owner's words. A puzzle that saves the game is one turn, and it ends in a draw. */
export const puzzlePrompt = (p: TacticPuzzle): string => p.goal === 'only-save' ? 'Get a draw this turn.' : ownerWords(p.prompt);

export function mountDailyPuzzles(host: PuzzleHost, now: () => Date = () => new Date()): PuzzleRun {
  const search = new URL(location.href).search, preview = previewTarget(search);
  // A preview keeps its run in memory: the stored run and the streak stay as they are.
  const progress = preview ? null : dailyHistory();
  let earlier = false, replay = false;
  let view: 'sheet' | 'list' | 'board' = 'sheet';
  const persist = (s: DailyPuzzleState) => {
    if (!replay) progress?.save(s, !earlier && s.activeSetNumber === dailyNumber(now()));
  };
  let state: DailyPuzzleState = preview ? previewState(preview.set, preview.index) : progress!.open(now());
  persist(state);
  let closed = false, playing: { puzzle: TacticPuzzle; game: Game; left: number } | null = null, cancelReveal: (() => void) | undefined;
  let hud: GauntletView<DailyPuzzleState> | null = null, sheet: GauntletView<unknown> | null = null;

  // The board includes the pause between puzzles, the Bot reply and the checkmate scene.
  const stopClock = preview ? undefined : watchDailyDate(now, () => {
    if (view === 'list') earlierSets();
    else if (view === 'sheet') currentSet();
  });
  const keep = (next: DailyPuzzleState) => { state = next; persist(next); hud?.update(next); };
  const show = (view: GauntletView<never>, parent: HTMLElement = document.body) => { sheet?.dispose(); sheet = view as GauntletView<unknown>; parent.append(view.element); view.focus(); };
  const closeSheet = () => { sheet?.dispose(); sheet = null; };
  const on = () => {
    document.documentElement.dataset.gauntlet = 'on';
    hud ??= renderPuzzleHud(state);
    if (!hud.element.isConnected) document.body.append(hud.element);
    hud.update(state);
  };
  function removeHud() {
    hud?.dispose(); hud = null;
    delete document.documentElement.dataset.gauntlet;
  }
  /** The screens go and the link loses its puzzle values. The run stays saved. */
  function cleanup() {
    if (closed) return;
    closed = true; playing = null; cancelReveal?.(); stopClock?.();
    closeSheet(); removeHud();
    const url = new URL(location.href);
    if (url.search !== search) return;
    // A link with both values (?learn=1&daily=1) opens the Daily Puzzles: Leave drops the Learn value too.
    for (const key of [...LINK_KEYS, 'learn']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  }
  function exit() { cleanup(); host.home(); }

  function currentSet() {
    if (!progress || closed) return;
    earlier = replay = false;
    removeHud();
    state = progress.open(now());
    persist(state);
    if (isComplete(state)) chronicle(); else startFolio();
  }

  function earlierSets() {
    if (!progress || closed) return;
    const current = dailyNumber(now());
    if (current === 1) return currentSet();
    removeHud();
    const selected = view === 'sheet' && earlier ? state.activeSetNumber : undefined;
    view = 'list';
    const actions = {
      onPick: (number: number) => {
        if (number >= dailyNumber(now())) return currentSet();
        earlier = true; replay = false;
        state = progress.earlier(number);
        if (isComplete(state)) chronicle(); else startFolio();
      },
      onBack: currentSet,
    }, plain = (): ReturnType<typeof renderEarlierSets> => {
      // The list has a place of its own in the history: Back of the browser goes to the box of the newest set, and not to Home.
      const list = renderEarlierSets(progress, current, selected, actions), { layers } = host; if (!layers) return list; let stands = false;
      return { ...list, focus() { if (!stands) { stands = true; layers.open(() => { if (stands) { stands = false; currentSet(); } }); } list.focus(); }, dispose() { list.dispose(); if (stands) { stands = false; void layers.close(); } } };
    };
    show((homeStands() ? paintedSheet(import('./hall-drawers').then(({ dayDrawers }) => dayDrawers(progress, current, selected, actions)), plain, currentSet, host.layers, true) : plain()) as GauntletView<never>);
  }

  /** An earlier set goes back to the list, and every other sheet to Home. */
  const outOf = (links: ReturnType<typeof navigation>) => links.earlier && links.onEarlier || exit;
  function navigation() {
    return { earlier, onEarlier: !preview && dailyNumber(now()) > 1 ? earlierSets : undefined };
  }

  function startFolio() {
    view = 'sheet';
    const model = { state, puzzles: setPuzzles(state.activeSetNumber) }, actions = {
      ...navigation(),
      onBegin: () => {
        if (!earlier && progress && state.activeSetNumber !== dailyNumber(now())) return currentSet();
        closeSheet(); void open();
      },
      onBack: exit,
      onPick: preview ? (index: 0 | 1 | 2) => { state = previewState(preview.set, index); closeSheet(); on(); void open(); } : undefined,
    }, plain = () => renderPuzzleStart(model, actions);
    show((homeStands() ? paintedSheet(import('./hall-box').then(box => box.startBox(model, actions)), plain, outOf(actions), earlier ? host.layers : undefined, earlier) : plain()) as GauntletView<never>);
  }

  /**
   * Open the puzzle in play on a new board: its start position, or `game` after the Bot's
   * reply, with `remainingTurns` for the solver.
   */
  async function open(game?: Game, remainingTurns = 0) {
    if (closed || isComplete(state)) return;
    view = 'board';
    const index = state.puzzleIndex;
    const puzzle = preview?.single && index === preview.index ? preview.single : setPuzzles(state.activeSetNumber)[index];
    const board = game ?? puzzleGame(puzzle);
    playing = { puzzle, game: board, left: game ? remainingTurns : puzzle.turns ?? 1 };
    on();
    // After the Bot's reply, a mate goal counts down: "Force mate within three turns." becomes "Now mate in 2.".
    const prompt = game ? countdownPrompt(puzzlePrompt(puzzle), puzzle.goal, remainingTurns) : puzzlePrompt(puzzle);
    const cardRule = game ? undefined : dailyCardRule(board);
    await host.play({ game: board, prompt, cardRule, boss: { title: puzzle.title, tier: sealName(index), portrait: goalPicture(puzzle) } });
  }

  /** The Chronicle. `cheer`: the line of the last puzzle, when the run completes now. */
  function chronicle(cheer?: string) {
    if (!isComplete(state)) return;
    view = 'sheet';
    on();
    // A board message (the cheer of puzzle 2) does not stay under the sheet: with reduced motion it has no timer.
    document.querySelectorAll('.play-toast').forEach(node => node.remove());
    const result = state, current = dailyNumber(now());
    function playAgain() {
      replay = true;
      state = firstState(result.activeSetNumber);
      closeSheet(); void open();
    }
    const next = earlier ? { label: 'Play again', open: playAgain }
      : !preview && result.activeSetNumber !== current ? { label: 'Open Daily #' + current, open: currentSet } : undefined;
    const picture = async () => {
      const legs = { copied: false, saved: false };
      const done = await shareDailyResult(result, WORDS_ONLY, defaultShareEnv(legs));
      if (done === 'failed') throw new Error('share failed');
      return done === 'cancelled' ? undefined : { done, ...legs } satisfies ShareReport;
    };
    // The solve still stands on the board only when it is this moment's own.
    let filmed = cheer !== undefined;
    const actions = {
      ...navigation(), next, unsaved: progress?.unsaved(result.activeSetNumber),
      onShare: async () => {
        const source = filmed && host.clip && document.querySelector<HTMLElement>('.look-page [data-key=share]');
        const record = source && temptation(setPuzzles(result.activeSetNumber)[2]);
        return source && record && host.clip?.(source, record, () => { filmed = false; void picture().catch(() => {}); }) ? undefined : picture();
      },
      onHome: exit,
    }, plain = () => renderPuzzleChronicle(result, actions, cheer);
    show((homeStands() ? paintedSheet(import('./hall-box').then(box => box.solvedBox(result, actions, cheer)), plain, outOf(actions), earlier ? host.layers : undefined, earlier) : plain()) as GauntletView<never>);
  }

  /** The whole answer of the puzzle in play, from its start. It never touches the run: the coin stays silver. */
  function answer(): boolean {
    if (closed || !playing) return false;
    const record = puzzleGame(playing.puzzle), turns = solutionTurns(playing.puzzle).map(({ lans }) => { record.playLan(lans); return record.history.length; });
    return host.answer?.(record, turns) ?? false;
  }

  // `?daily=1&set=27&puzzle=2&answer=1`: the answer, for a look at its page. No button of the game opens it yet. The sword hangs a moment after the board.
  const showAnswer = (tries: number) => { if (!answer() && playing && tries) setTimeout(showAnswer, 250, tries - 1); };
  if (isComplete(state)) chronicle(); else if (preview?.direct) void open().then(() => { if (new URLSearchParams(search).get('answer') === '1') showAnswer(40); }); else startFolio();

  return {
    turnDone(game) {
      if (closed || !playing || playing.game !== game) return false;
      const { puzzle, left } = playing, asleep = puzzle.sleeps ? judgeSleeping(puzzle, game, left) : undefined, verdict = asleep ?? judgeTurn(puzzle, game);
      if (verdict.kind === 'wrong') {
        // The game's refusal cue: the same sound and buzz as a tap that the board refuses.
        sound('no'); pulse('refuse');
        keep(recordMiss(state));
        // A wrong turn goes back alone, on the same board: the right turns before it stay.
        takeBack(game);
        refuse(host);
        return true;
      }
      // The Bot sleeps: the same board, and it is your turn again.
      if (verdict.kind === 'again') { void open(verdict.game, verdict.remainingTurns); return true; }
      if (verdict.kind === 'reply') {
        // The game page says the reply and the new task when the board stands. A second message here would cut it off.
        game.playLan(verdict.lans);
        const shown = open(game, verdict.remainingTurns);
        // The Bot's answer was the end: you are stuck, and that is what you wanted.
        if (!verdict.remainingTurns) void shown.then(() => { if (!closed && playing?.game === game) solve(puzzle, game); });
        return true;
      }
      solve(puzzle, game);
      return true;
    },
    moved() {},
    ended() {},
    exit: { label: 'Home', go: exit },
    leave: cleanup,
  };

  function solve(puzzle: TacticPuzzle, game: Game) {
    const index = state.puzzleIndex;
    // Another tab can end the day before, or this same set, while this board is open.
    state = recordSolve(progress && !earlier ? progress.credited(state) : state, now(), earlier);
    persist(state);
    if (isComplete(state) && !replay) state = progress?.read(state.activeSetNumber) ?? state;
    // The strip stamps the solved seal and keeps its title until the next puzzle opens.
    hud?.update(solvedView(state, index));
    playing = null;
    const head = `${sealName(index)}: solved.`, line = finishLine(puzzle, game), cheer = `${head} ${line}`;
    const last = isComplete(state);
    // host.solved plays the board's win moment and its cue (main.ts puzzleWin), so the controller plays none.
    // The narrator of the solved board shows the cheer: no message goes over the next board.
    host.solved(head, line);
    host.announce(cheer);
    // A single-puzzle ?id= link stays on its solved board so the tester can read the solution line.
    if (!preview?.single) {
      if (last) {
        cancelReveal = afterLastSolve(() => {
          if (closed) return;
          sound('streakClear'); chronicle(cheer);
        });
      } else {
        const next = renderPuzzleNext(() => {
          if (closed || sheet?.element !== next.element) return;
          closeSheet();
          void open();
        });
        show(next, document.body.querySelector<HTMLElement>('.play-game') ?? document.body);
      }
    }
  }
}

/** The strip during the pause after a solve: the solved seal in its wax, and its title. */
export const solvedView = (s: DailyPuzzleState, index: DailyPuzzleState['puzzleIndex']): DailyPuzzleState => isComplete(s) ? s : { ...s, puzzleIndex: index };

/**
 * The share sheet where the browser has one. Else share.ts saves the PNG and copies the text; `legs` records
 * each leg that worked, so the Chronicle tells the player both.
 */
function defaultShareEnv(legs: { copied: boolean; saved: boolean }) {
  const nav = globalThis.navigator;
  return {
    share: typeof nav?.share === 'function' ? (data: ShareData) => nav.share(data) : undefined,
    canShare: typeof nav?.canShare === 'function' ? (data: ShareData) => nav.canShare(data) : undefined,
    copy: async (text: string) => (legs.copied = await copyText(text)),
    download: (blob: Blob, filename: string) => (legs.saved = downloadBlob(blob, filename)),
  };
}
