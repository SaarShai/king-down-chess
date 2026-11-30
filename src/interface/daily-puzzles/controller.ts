/**
 * The Daily Puzzles on the game page. main.ts loads this module only for a `?daily=1` or `?puzzles=1` link, so
 * the default page has no puzzle code, node or storage key.
 *
 * The controller owns the run (`kingdown.dailyPuzzles.v1`, src/puzzles/daily.ts) and its screens. The game page
 * owns the board: `host.play` opens a puzzle on it, and `turnDone` judges each turn that the player ends. The
 * Bot never thinks in a puzzle: a two-turn puzzle plays the Bot's written reply. A puzzle never writes
 * `kingdown.save`.
 */
import type { Game } from '../../game';
import {
  isComplete, loadDailyPuzzles, openState, recordMiss, recordSolve, saveDailyPuzzles, setPuzzles, type DailyPuzzleState,
} from '../../puzzles/daily';
import { judgeTurn, puzzleGame } from '../../puzzles/play';
import type { TacticPuzzle } from '../../puzzles';
import { bossPortrait, ownerWords } from '../gauntlet/view-types';
import { renderPuzzleChronicle, renderPuzzleHud, renderPuzzleStart, sealName } from './screens';
import { renderDailyShareCard, shareDailyResult } from './share';
import type { GauntletView } from '../gauntlet/view-types';

/** The game page side (main.ts). */
export interface PuzzleHost {
  /** Open a puzzle on the game screen. The narrator shows `prompt` while the player chooses. */
  play(round: { game: Game; prompt: string; boss: { title: string; tier: string; portrait: string } }): Promise<void>;
  /** A short message over the board. */
  notice(line: string): void;
  /** The puzzle is solved: the board takes no more input, and the narrator shows `line`. */
  solved(line: string): void;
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
}

export const WRONG_MOVE = 'Not the winning move — try again';
/** The links that open the Daily Puzzles. */
const LINK_KEYS = ['daily', 'puzzles'];
/** The pause after a solve, so the board shows the winning move first. */
const SOLVED_PAUSE_MS = 1200;

/** A `?daily=1` or `?puzzles=1` link. */
export const isPuzzleLink = (search: string): boolean => {
  const q = new URLSearchParams(search);
  return q.get('daily') === '1' || q.get('puzzles') === '1';
};

/** The narrator line of a puzzle: its element and goal, in the owner's words. */
export const puzzlePrompt = (p: TacticPuzzle): string => ownerWords(p.prompt);

export function mountDailyPuzzles(host: PuzzleHost, now: () => Date = () => new Date()): PuzzleRun {
  let state: DailyPuzzleState = openState(loadDailyPuzzles(), now());
  saveDailyPuzzles(state);
  let closed = false, playing: { puzzle: TacticPuzzle; game: Game } | null = null, pause: ReturnType<typeof setTimeout> | undefined;
  let hud: GauntletView<DailyPuzzleState> | null = null, sheet: GauntletView<unknown> | null = null;

  const keep = (next: DailyPuzzleState) => { state = next; saveDailyPuzzles(next); hud?.update(next); };
  const show = (view: GauntletView<never>) => { sheet?.dispose(); sheet = view as GauntletView<unknown>; document.body.append(view.element); view.focus(); };
  const closeSheet = () => { sheet?.dispose(); sheet = null; };
  const on = () => {
    document.documentElement.dataset.gauntlet = 'on';
    hud ??= renderPuzzleHud(state, { onLeave: exit });
    if (!hud.element.isConnected) document.body.append(hud.element);
    hud.update(state);
  };
  /** The screens go and the link loses its puzzle values. The run stays saved. */
  function cleanup() {
    if (closed) return;
    closed = true; playing = null; clearTimeout(pause);
    closeSheet(); hud?.dispose(); hud = null;
    delete document.documentElement.dataset.gauntlet;
    const url = new URL(location.href);
    for (const key of LINK_KEYS) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  }
  function exit() { cleanup(); host.home(); }

  function startFolio() {
    show(renderPuzzleStart({ state, puzzles: setPuzzles(state.activeSetNumber) }, {
      onBegin: () => { closeSheet(); on(); void open(); },
      onBack: exit,
    }) as GauntletView<never>);
  }

  /** Open the puzzle in play on a new board: its start position (also after a wrong move). */
  async function open(game?: Game) {
    if (closed || isComplete(state)) return;
    const index = state.puzzleIndex, puzzle = setPuzzles(state.activeSetNumber)[index];
    const board = game ?? puzzleGame(puzzle);
    playing = { puzzle, game: board };
    on();
    await host.play({ game: board, prompt: puzzlePrompt(puzzle), boss: { title: 'Bot', tier: sealName(index), portrait: bossPortrait(index * 2) } });
  }

  function chronicle() {
    if (!isComplete(state)) return;
    on();
    const card = renderDailyShareCard(state);
    show(renderPuzzleChronicle(state, {
      onShare: async () => {
        const done = await shareDailyResult(state, card, defaultShareEnv());
        if (done === 'failed') throw new Error('share failed');
        return done === 'cancelled' ? undefined : done;
      },
      onHome: exit,
    }) as GauntletView<never>);
  }

  if (isComplete(state)) chronicle(); else startFolio();

  return {
    turnDone(game) {
      if (closed || !playing || playing.game !== game) return false;
      const { puzzle } = playing, verdict = judgeTurn(puzzle, game);
      if (verdict.kind === 'wrong') {
        keep(recordMiss(state));
        void open().then(() => { if (!closed) host.notice(WRONG_MOVE); });
        return true;
      }
      if (verdict.kind === 'reply') {
        game.playLan(verdict.lans);
        void open(game).then(() => { if (!closed) host.announce('The Bot replies. Your turn.'); });
        return true;
      }
      const index = state.puzzleIndex;
      keep(recordSolve(state, now()));
      playing = null;
      host.solved(game.status === 'checkmate' ? 'Checkmate.' : 'Solved.');
      host.notice(`${sealName(index)}: solved${state.results[index] === 'clean' ? ' clean' : ''}. ${puzzle.explanation}`);
      clearTimeout(pause);
      pause = setTimeout(() => { if (closed) return; if (isComplete(state)) chronicle(); else void open(); }, SOLVED_PAUSE_MS);
      return true;
    },
    moved() {},
    ended() {},
    leave: cleanup,
  };
}

/** The share sheet where the browser has one (share.ts adds the clipboard and the PNG download). */
function defaultShareEnv() {
  const nav = globalThis.navigator;
  return {
    share: typeof nav?.share === 'function' ? (data: ShareData) => nav.share(data) : undefined,
    canShare: typeof nav?.canShare === 'function' ? (data: ShareData) => nav.canShare(data) : undefined,
  };
}
