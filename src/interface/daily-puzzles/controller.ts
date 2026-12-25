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
import type { Game } from '../../game';
import { dailyNumber } from '../../puzzles/daily-calendar';
import { dailyHistory } from '../../puzzles/daily-history';
import {
  firstState, isComplete, recordMiss, recordSolve, setPuzzles, type DailyPuzzleState,
} from '../../puzzles/daily';
import { DAILY_SETS } from '../../puzzles/daily-sets';
import { SEASON_1_RESERVE, seasonPuzzle } from '../../puzzles/season-1';
import { finishLine } from '../../puzzles/finish-line';
import { countdownPrompt, judgeTurn, puzzleGame } from '../../puzzles/play';
import type { TacticPuzzle } from '../../puzzles';
import { copyText } from '../../clipboard';
import { downloadBlob } from '../gauntlet/share';
import { vignetteSource } from '../play/journey';
import { ownerWords } from '../gauntlet/view-types';
import { pulse, sound } from '../play/fx';
import { RETRY_AT_ZERO, renderPuzzleChronicle, renderPuzzleHud, renderPuzzleNext, renderPuzzleStart, sealName, type ShareReport } from './screens';
import { watchDailyDate } from './day-change';
import { renderEarlierSets } from './earlier';
import { renderDailyShareCard, shareDailyResult } from './share';
import type { GauntletView } from '../gauntlet/view-types';
import { hold, spring, trapReply, type TrapBoard } from './spring';
import { wrongReason } from './missed-mate';
import { dailyCardRule } from './card-rule';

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
  /** Go to Home. The game page then calls `leave` when a puzzle was open. */
  home(): void;
  announce(line: string): void;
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

export const WRONG_MOVE = 'Not the right move — try again';
/** The links that open the Daily Puzzles, and the preview values of a set or one puzzle. */
const LINK_KEYS = ['daily', 'puzzles', 'set', 'puzzle', 'id'];
/** Leave the solved board visible briefly when there is no checkmate scene. */
export const SOLVED_PAUSE_MS = 900;

/** Practice and Daily share the same scene. It signals both the last frame and a skip with puzzle-fall. */
function afterLastSolve(reveal: () => void) {
  const screen = document.body.querySelector('.play-game');
  // The full scene mounts, and marks the screen, on the next frame. Its skip button is there at once.
  if (screen && (screen.hasAttribute('data-finale') || screen.querySelector('.first-skip'))) {
    screen.addEventListener('puzzle-fall', reveal, { once: true });
    return () => screen.removeEventListener('puzzle-fall', reveal);
  }
  const finish = () => { cancel(); reveal(); };
  const pause = setTimeout(finish, SOLVED_PAUSE_MS);
  function cancel() { clearTimeout(pause); screen?.removeEventListener('click', finish, true); }
  screen?.addEventListener('click', finish, true);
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

/** The narrator line of a puzzle: its element and goal, in the owner's words. */
export const puzzlePrompt = (p: TacticPuzzle): string => ownerWords(p.prompt);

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
  let closed = false, playing: { puzzle: TacticPuzzle; game: Game; mateDue: boolean } | null = null, cancelReveal: (() => void) | undefined;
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
    show(renderEarlierSets(progress, current, selected, {
      onPick: number => {
        if (number >= dailyNumber(now())) return currentSet();
        earlier = true; replay = false;
        state = progress.earlier(number);
        if (isComplete(state)) chronicle(); else startFolio();
      },
      onBack: currentSet,
    }));
  }

  function navigation() {
    return { earlier, onEarlier: !preview && dailyNumber(now()) > 1 ? earlierSets : undefined };
  }

  function startFolio() {
    view = 'sheet';
    show(renderPuzzleStart({ state, puzzles: setPuzzles(state.activeSetNumber) }, {
      ...navigation(),
      onBegin: () => {
        if (!earlier && progress && state.activeSetNumber !== dailyNumber(now())) return currentSet();
        closeSheet(); void open();
      },
      onBack: exit,
      onPick: preview ? index => { state = previewState(preview.set, index); closeSheet(); on(); void open(); } : undefined,
    }) as GauntletView<never>);
  }

  /**
   * Open the puzzle in play on a new board: its start position (also after a wrong move), or `game` after the Bot's
   * reply, with `remainingTurns` for the solver.
   */
  async function open(game?: Game, remainingTurns = 0) {
    if (closed || isComplete(state)) return;
    view = 'board';
    const index = state.puzzleIndex;
    const puzzle = preview?.single && index === preview.index ? preview.single : setPuzzles(state.activeSetNumber)[index];
    const board = game ?? puzzleGame(puzzle);
    const mateDue = puzzle.goal === 'mate-in-1' || puzzle.goal === 'card-mate' || (remainingTurns === 1 && puzzle.goal.startsWith('mate-in-'));
    playing = { puzzle, game: board, mateDue };
    on();
    // After the Bot's reply, a mate goal counts down: "Force mate within three turns." becomes "Now mate in 2.".
    const prompt = game ? countdownPrompt(puzzlePrompt(puzzle), puzzle.goal, remainingTurns) : puzzlePrompt(puzzle);
    const cardRule = game ? undefined : dailyCardRule(board);
    await host.play({ game: board, prompt, cardRule, boss: { title: puzzle.title, tier: sealName(index), portrait: vignetteSource(puzzle, true) } });
  }

  /** The Chronicle. `cheer`: the line of the last puzzle, when the run completes now. */
  function chronicle(cheer?: string) {
    if (!isComplete(state)) return;
    view = 'sheet';
    on();
    // A board message (the cheer of puzzle 2) does not stay under the sheet: with reduced motion it has no timer.
    document.querySelectorAll('.play-toast').forEach(node => node.remove());
    const result = state, card = renderDailyShareCard(result), current = dailyNumber(now());
    function playAgain() {
      replay = true;
      state = firstState(result.activeSetNumber);
      closeSheet(); void open();
    }
    const next = earlier ? { label: 'Play again', open: playAgain }
      : !preview && result.activeSetNumber !== current ? { label: 'Open Daily #' + current, open: currentSet } : undefined;
    show(renderPuzzleChronicle(result, {
      ...navigation(), next,
      onShare: async () => {
        const legs = { copied: false, saved: false };
        const done = await shareDailyResult(result, card, defaultShareEnv(legs));
        if (done === 'failed') throw new Error('share failed');
        return done === 'cancelled' ? undefined : { done, ...legs } satisfies ShareReport;
      },
      onHome: exit,
    }, cheer) as GauntletView<never>);
  }

  if (isComplete(state)) chronicle(); else if (preview?.direct) void open(); else startFolio();

  return {
    turnDone(game) {
      if (closed || !playing || playing.game !== game) return false;
      const { puzzle } = playing, verdict = judgeTurn(puzzle, game);
      if (verdict.kind === 'wrong') {
        // The game's refusal cue: the same sound and buzz as a tap that the board refuses.
        sound('no'); pulse('refuse');
        const cost = state.heartsLeft > 0;
        keep(recordMiss(state));
        // Only a planted mistake belongs to the written replay.
        const why = verdict.trapWhy ? ownerWords(verdict.trapWhy) : wrongReason(game, playing.mateDue);
        const line = cost && state.heartsLeft === 0 ? `${why ?? `${WRONG_MOVE}.`} ${RETRY_AT_ZERO}` : why ?? WRONG_MOVE;
        const reply = verdict.trapWhy && host.trap && trapReply(game, puzzle.trap?.reply);
        if (reply) host.trap?.()?.screen.setAttribute('data-trap', 'opening');
        void open().then(() => {
          if (closed) return;
          const field = host.trap?.();
          if (!field) host.notice(line);
          else {
            host.announce(line);
            if (reply) spring(field, reply, line, cost); else hold(field, line);
          }
        });
        return true;
      }
      if (verdict.kind === 'reply') {
        // The game page says the reply and the new task when the board stands. A second message here would cut it off.
        game.playLan(verdict.lans);
        void open(game, verdict.remainingTurns);
        return true;
      }
      const index = state.puzzleIndex;
      // Another tab can end the day before, or this same set, while this board is open.
      state = recordSolve(progress && !earlier ? progress.credited(state) : state, now(), earlier);
      persist(state);
      if (isComplete(state) && !replay) state = progress?.read(state.activeSetNumber) ?? state;
      // The strip stamps the solved seal and keeps its title until the next puzzle opens.
      hud?.update(solvedView(state, index));
      playing = null;
      const head = `${sealName(index)}: solved${state.results[index] === 'clean' ? ' clean' : ''}.`, line = finishLine(puzzle, game), cheer = `${head} ${line}`;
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
      return true;
    },
    moved() {},
    ended() {},
    exit: { label: 'Home', go: exit },
    leave: cleanup,
  };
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
