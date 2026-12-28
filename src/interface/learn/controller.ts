import { lessonLine, lessonWords } from '../lesson-words';
/**
 * Learn the pieces: the 20 teaching puzzles on the game page. main.ts loads this module only for a `?learn=`
 * link, so the default page has no Learn code, node or storage key.
 *
 * The controller owns the progress (`kingdown.learn.v1`, src/puzzles/campaign-store.ts) and its screens. The
 * game page owns the board: `host.play` opens a puzzle on it, and `turnDone` judges each turn that the player
 * ends. The Bot never thinks here: a two-turn puzzle plays the Bot's written reply. Learn never writes
 * `kingdown.save`. A wrong move goes back alone, with three words and no reason.
 */
import type { Game } from '../../game';
import { findKing, sqName } from '../../rules/engine';
import { CAMPAIGN, hintFor, type PuzzleHint, type StagedTurn } from '../../puzzles/campaign';
import {
  isComplete, loadLearn, openState, recordHint, recordMiss, recordSolve, saveLearn, type LearnState,
} from '../../puzzles/campaign-store';
import { countdownPrompt, judgeTurn, puzzleGame } from '../../puzzles/play';
import { sealsEarned } from '../play/seals';
import { homeStands } from '../play/hall/asked';
import { paintedSheet } from '../play/hall/painted';
import { vignetteSource } from '../play/journey';
import { refuse, type TrapBoard } from '../daily-puzzles/spring';
import { takeBack } from '../play/wrong-move';
import { ownerWords } from '../gauntlet/view-types';
import { pulse, sound } from '../play/fx';
import type { TacticPuzzle } from '../../puzzles';
import * as dom from './screens';
import { creditBeast, practiceNumber, nextOpeningPuzzle, puzzleOrder, mapTarget } from './trail';
import { TOTAL, cheerView, isOpen, type CheerView, type LearnView, type StripActions } from './screens';

/** The hint that the board shows: square names, and the card or the King's power to press first. */
export interface BoardHint { squares: string[]; card?: string; power?: boolean }

/** The game page side (main.ts). */
export interface LearnHost {
  /** Continue with the first challenge the player has yet to solve: an opening board, then the campaign. */
  afterWarmup?: boolean;
  /** Start a normal Bot game only when this does not displace another game. */
  bot?(): void;
  daily?(): void;
  /** Look a piece, a king or a card up. Learn is the one door to the Guide on Home. */
  guide?(section: string): void;
  /** Open a puzzle on the game screen. The narrator shows `prompt` while the player chooses. */
  play(round: { game: Game; prompt: string; boss: { title: string; tier: string; portrait: string } }, replaceRoute?: boolean): Promise<void>;
  /** A short message over the board. */
  notice(line: string): void;
  /** The board in play: "Not this move." stands on the paper of its puzzle. */
  trap?(): TrapBoard | undefined;
  /** The puzzle is solved: the board takes no more input, plays its win moment, and the narrator shows `line`. */
  solved(line: string): void;
  /** Go to Home. The game page then calls `leave`. */
  home(): void;
  /** The map takes its place in the history. True: the page goes back to the map that opened this puzzle, and opens it again. */
  toMap?(): boolean;
  practice?(back: () => void, replay?: 0 | 2, next?: () => void, beast?: boolean): LearnView;
  announce(line: string): void;
  /** The open turn on the board: the steps that the player staged and did not end yet. */
  draft(): StagedTurn | undefined;
  /** Show the hint on the board (null: no hint). */
  hint(hint: BoardHint | null): void;
  /** True when the player asks for reduced motion. */
  reduced?(): boolean;
}

/** The calls of the game page into the run. */
export interface LearnRun {
  /** The player ended a turn on `game`. True: the run takes the turn, and the Bot does not reply. */
  turnDone(game: Game): boolean;
  /** The player staged or removed a step: the hint goes. */
  moved(): void;
  ended(): void;
  leave(): void;
  /** The one way out of a puzzle: the Menu shows it. */
  readonly exit: { label: string; go(): void };
  /** After the solve the paper of the puzzle says how. Before it the game page reads the prompt. */
  task(): { goal: string; line: string; picture: string } | undefined;
}

/** The screens. The page uses ./screens; the unit tests give their own. */
export interface LearnScreens {
  map(s: LearnState, actions: { earned?: number; onPlay(index: number): void; onBack(): void; onGuide?(section: string): void; onPractice?(replay?: 0 | 2): void }): LearnView<LearnState>;
  strip(index: number, actions: StripActions): LearnView<number>;
  cheer(view: CheerView, actions: { onNext(): void; onMap(): void }): LearnView;
  complete(s: LearnState, actions: { earned?: number; onBot?(): void; onAgain(): void; onDaily(): void; onHome(): void }, hints?: boolean): LearnView<LearnState>;
  frame(on: boolean): void;
}

/** The page around the run: storage, the address and the clock. The unit tests give their own. */
export interface LearnEnv {
  seals?(): number;
  load(): LearnState | null;
  save(s: LearnState): void;
  /** Remove `key` from the address, with no new history entry. */
  dropParam(key: string): void;
  /** Open another page of the game. */
  go(url: string): void;
  now(): Date;
}

export const HINT_UNDO = 'Undo your move. Then ask for a hint.';
/** Hints are parked (KD-2026-12-13-HINTS). Set true, or open a link with `hints=on`, to bring them back unchanged. */
export const HINTS_ON = false;
export function hintsOn(search: string): boolean { return HINTS_ON || new URLSearchParams(search).get('hints') === 'on'; }
export const LINK_KEY = 'learn';
/** The pause after a solve, so the board shows the win first. */
export const SOLVED_PAUSE_MS = 900;
const REDUCED_PAUSE_MS = 250;

/**
 * The link value: 0 opens the map (`?learn=1`), 1 to 19 opens that puzzle (`?learn=2` to `?learn=20`).
 * Null: no Learn link.
 */
export function learnLink(search: string): number | null {
  // The same values as the link test of main.ts: 1 to 20, with no lead zero.
  const value = new URLSearchParams(search).get(LINK_KEY) ?? '';
  if (!/^[1-9]\d?$/.test(value)) return null;
  const n = Number(value);
  return n <= TOTAL ? n - 1 : null;
}

/** The narrator line of a puzzle: its campaign goal (src/puzzles/campaign.ts), in the owner's words. */
export const goalLine = (p: TacticPuzzle): string => ownerWords(lessonLine(p.id, CAMPAIGN.find(s => s.puzzle.id === p.id)?.goal ?? p.prompt));

/** The hint at a level: 1 shows the piece to move (and the card or power to press), 2 also shows the target. */
export function boardHint(hint: PuzzleHint, level: 1 | 2, game: Game): BoardHint {
  let squares = hint.squares;
  // Firewall stages by a tap on the own King (src/interface/play/main.ts, a direct action).
  if (!squares.length && hint.card === 'Firewall') {
    const king = findKing(game.pos.board, game.pos.turn);
    if (king >= 0) squares = [sqName(king)];
  }
  return { squares: level === 1 ? squares.slice(0, 1) : squares, ...(hint.card && { card: hint.card }), ...(hint.power && { power: true }) };
}

/** In the hall, and on the phone with its painted Home, the map is the open book. Its code and its pictures come only there. */
const map: LearnScreens['map'] = (s, actions) => homeStands()
  ? paintedSheet(import('./hall-book').then(({ hallBook }) => hallBook(s, actions)), () => dom.renderMap(s, actions), actions.onBack) : dom.renderMap(s, actions);
const domScreens: LearnScreens = { map, strip: dom.renderStrip, cheer: dom.renderCheer, complete: dom.renderComplete, frame: dom.frame };

const defaultEnv = (search: string): LearnEnv => ({
  load: () => loadLearn(),
  seals: sealsEarned,
  save: s => { saveLearn(s); },
  dropParam: key => {
    const url = new URL(location.href);
    if (url.search !== search) return;
    url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  },
  go: url => location.assign(url),
  now: () => new Date(),
});

export function mountLearn(host: LearnHost, search: string = location.search, screens: LearnScreens = domScreens, env: LearnEnv = defaultEnv(search)): LearnRun {
  const asked = learnLink(search), hints = hintsOn(search);
  let state: LearnState = openState(env.load());
  let earned = env.seals?.() ?? 0;
  let closed = false, playing: { index: number; game: Game; left: number } | null = null, pause: ReturnType<typeof setTimeout> | undefined;
  let told: { goal: string; line: string; picture: string } | undefined;
  let strip: LearnView<number> | null = null, sheet: LearnView<unknown> | null = null, hintLevel: 0 | 1 | 2 = 0, fromMap = false;

  /** Another tab can have solved puzzles since this one read the store, and the Guide over a puzzle marks its moves there: a write never drops them. */
  const keep = (next: LearnState) => {
    const saved = env.load();
    state = { ...next, solved: [...new Set([...(saved?.solved ?? []), ...next.solved])], ...(saved?.tried && { tried: saved.tried }) };
    env.save(state);
  };
  const show = <M>(view: LearnView<M>) => { sheet?.dispose(); sheet = view as LearnView<unknown>; view.focus(); };
  const closeSheet = () => { sheet?.dispose(); sheet = null; };
  const clearHint = () => { if (hintLevel) host.hint(null); hintLevel = 0; };
  const stripOn = (index: number) => {
    screens.frame(true);
    if (strip) strip.update(index);
    else strip = screens.strip(index, { ...(hints && { onHint: hint }), progress: () => state, earned: host.practice ? earned : undefined });
  };
  const stripOff = () => { strip?.dispose(); strip = null; };

  /** The screens go and the link loses its Learn value. The progress stays saved. */
  function cleanup() {
    if (closed) return;
    closed = true; playing = null; clearTimeout(pause);
    closeSheet(); stripOff(); screens.frame(false);
    env.dropParam(LINK_KEY);
  }
  function exit() { cleanup(); host.home(); }

  const carry = () => {
    earned = env.seals?.() ?? 0;
    const next = creditBeast(state, earned, env.now());
    if (next !== state) keep(next);
  };

  function opening(replay?: 0 | 2) {
    const practice = host.practice;
    if (!practice) return;
    const step = replay ?? nextOpeningPuzzle(state, earned);
    const beast = state.solved.includes(CAMPAIGN[1].puzzle.id);
    show(practice(() => { carry(); map(); }, step === 1 || step === null ? undefined : step, () => {
      carry();
      if (isComplete(state)) complete();
      else void open(mapTarget(state, earned));
    }, beast));
  }

  function map() {
    clearTimeout(pause); playing = null; clearHint();
    if (host.toMap?.()) return;
    stripOff(); fromMap = true;
    const practice = host.practice;
    show(screens.map(state, { earned: practice ? earned : undefined, onPlay: index => { void open(index); }, onBack: exit,
      onGuide: host.guide && (section => { cleanup(); host.guide?.(section); }),
      onPractice: practice ? opening : undefined,
    }));
  }

  function complete() {
    clearTimeout(pause); playing = null; clearHint(); stripOff();
    show(screens.complete(state, {
      earned: host.practice ? earned : undefined,
      onBot: host.bot && (() => { cleanup(); host.bot?.(); }),
      onAgain: () => { if (host.practice) opening(0); else void open(puzzleOrder(earned)[0]); },
      onDaily: () => { cleanup(); if (host.daily) host.daily(); else env.go('?daily=1'); },
      onHome: exit,
    }, hints));
  }

  /**
   * Open puzzle `index` on a new board: its start position, or `game` after the Bot's reply.
   * `line` goes to the live region when the board is ready: the goal.
   * `direct`: open the puzzle also when it is locked: a `?learn=<n>` link (for proof pictures), and the
   * reply of the puzzle in play. The progress stays.
   */
  async function open(index: number, { game, line, remainingTurns = 0, direct = false, replaceRoute = false }: { game?: Game; line?: string; remainingTurns?: number; direct?: boolean; replaceRoute?: boolean } = {}) {
    if (closed || !direct && !isOpen(state, index, earned)) return;
    clearTimeout(pause); closeSheet(); clearHint();
    if (!game && state.current !== index && isOpen(state, index)) keep(openState(state, index));
    const puzzle = CAMPAIGN[index].puzzle, board = game ?? puzzleGame(puzzle);
    playing = { index, game: board, left: game ? remainingTurns : puzzle.turns ?? 1 }; told = undefined;
    stripOn(index);
    // After the Bot's reply, a mate goal counts down: "Mate in 2." becomes "Now mate in 1.".
    const prompt = game ? countdownPrompt(goalLine(puzzle), puzzle.goal, remainingTurns) : goalLine(puzzle);
    const number = host.practice ? practiceNumber(index) : index + 1;
    await host.play({ game: board, prompt, boss: { title: puzzle.title, tier: `Puzzle ${number}`, portrait: vignetteSource(puzzle) } }, replaceRoute);
    if (closed) return;
    // The game page itself says your side, the goal and the Bot's reply: a second message would cut them off.
    if (!game && line) host.announce(line);
  }

  function hint() {
    if (closed || !playing) return;
    const { index, game } = playing, found = hintFor(CAMPAIGN[index].puzzle, game, host.draft());
    if (!found) { host.notice(HINT_UNDO); return; }
    const level: 1 | 2 = hintLevel === 0 ? 1 : 2;
    if (level > hintLevel) keep(recordHint(state, CAMPAIGN[index].puzzle.id));
    hintLevel = level;
    const shown = boardHint(found, level, game);
    host.hint(shown);
    host.announce(hintWords(shown, level));
  }

  function solved(index: number, game: Game) {
    const id = CAMPAIGN[index].puzzle.id, wasComplete = isComplete(state);
    keep(recordSolve(state, id, env.now()));
    playing = null; clearHint();
    const last = isComplete(state) && (!wasComplete || index === TOTAL - 1);
    const missing = host.practice && nextOpeningPuzzle(state, earned) !== null;
    const view = cheerView(index, last && !missing), goal = game.status === 'checkmate' ? lessonWords.solved : 'Solved';
    told = { goal, line: view.line, picture: vignetteSource(CAMPAIGN[index].puzzle) };
    host.solved(`${goal}.`);
    strip?.update(index);
    const order = puzzleOrder(earned);
    const next = wasComplete ? order[order.indexOf(index) + 1] ?? 0 : mapTarget(state, earned);
    host.announce(`${view.tag}. ${view.line}`);
    clearTimeout(pause);
    pause = setTimeout(() => {
      if (closed) return;
      show(screens.cheer(view, { onNext: () => { if (last && missing) opening(); else if (last) complete(); else void open(next); }, onMap: map }));
    }, host.reduced?.() ? REDUCED_PAUSE_MS : SOLVED_PAUSE_MS);
  }

  carry();
  // A direct link opens before the player acts, so it uses the entry of the link.
  if (asked !== null && asked > 0) void open(asked, { direct: true, replaceRoute: true });
  else if (host.afterWarmup && host.practice && nextOpeningPuzzle(state, earned) !== null) opening();
  else if (host.afterWarmup && !isComplete(state)) {
    // A shortcut into the next puzzle still needs a way back to the full map.
    fromMap = true;
    void open(mapTarget(state, earned), { replaceRoute: true });
  }
  else map();

  return {
    turnDone(game) {
      if (closed || !playing || playing.game !== game) return false;
      const { index } = playing, verdict = judgeTurn(CAMPAIGN[index].puzzle, game);
      clearHint();
      if (verdict.kind === 'wrong') {
        // The game's refusal cue: the same sound and buzz as a tap that the board refuses.
        sound('no'); pulse('refuse');
        keep(recordMiss(state, CAMPAIGN[index].puzzle.id));
        // The same board and the same game: the page draws the piece on its way home, and the next move can follow at once.
        takeBack(game);
        refuse(host);
        return true;
      }
      if (verdict.kind === 'reply') {
        game.playLan(verdict.lans);
        void open(index, { game, remainingTurns: verdict.remainingTurns, direct: true });
        return true;
      }
      solved(index, game);
      return true;
    },
    moved() { clearHint(); },
    ended() {},
    task: () => told,
    get exit() { return fromMap ? { label: 'Learn map', go: map } : { label: 'Home', go: exit }; },
    leave: cleanup,
  };
}

/** The words that the live region reads for a hint. */
export function hintWords(h: BoardHint, level: 1 | 2): string {
  const control = h.card ? `Play the ${cardWords(h.card)} card. ` : h.power ? 'Use your King’s power. ' : '';
  const [from, to] = h.squares;
  if (!from) return `Hint: ${control.trim() || 'Look at the board.'}`;
  return `Hint: ${control}${level === 2 && to ? `${from} to ${to}.` : `Start on ${from}.`}`;
}
const cardWords = (card: string): string => ownerWords(card === 'IceWall' ? 'Ice Wall' : card);
