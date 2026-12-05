/**
 * The What If line of the result card (new page, solo games against Bot Brain on the website; owner request 2026-12-05).
 * A background coach (src/ai/what-if-coach.ts) grades each committed player turn in its own worker, and the result card
 * reads the grades back in one short line. The coach module loads with a dynamic import: the page entry and the home
 * preload keep no search, no evaluation and no net weights.
 */
import { Engine, type Game } from '../../game';
import type { Color, Move, Position } from '../../rules/engine';
import type { BrowserCoachSeam, WhatIfReport } from '../../ai/what-if-coach';
import { sentence } from './texts';

/**
 * The coach of the page. Slices of 60 ms in the coach worker, with a node cap, so a frozen clock (a check with a fake
 * clock) cannot make one reveal grade run long. `maxRevealMs`: the time that the reveal may spend grading, on the page
 * thread, the turns that the worker did not reach. With 80 ms, a resign at once on a long game took 80.6 ms at full
 * speed and 89.7 ms at a quarter of the processor speed (the what-if browser check, 2026-12-05); 60 ms keeps the whole
 * reveal well under 100 ms there.
 */
export const COACH_OPTIONS = Object.freeze({ sliceTimeMs: 60, sliceNodeBudget: 25_000, maxRevealMs: 60 });

/** About two lines of the result card on the desktop rail (15 px text, some 45 characters a line): a longer pair of steps leaves out "Better: …". */
export const WHAT_IF_PAIR_CHARS = 84;

type Entry = { pos: Position; move: Move };

/** The round of history entry `ply`, counted as the turns log counts it (history.ts): a change of side starts a turn, two turns make a round. */
export function roundOf(history: readonly Entry[], ply: number): number {
  let side = -1, turn = 0;
  for (let i = 0; i <= ply && i < history.length; i++) if (history[i].pos.turn !== side) { side = history[i].pos.turn; turn++; }
  return Math.ceil(turn / 2);
}

/**
 * The line for a report, in page words: `sentence()` for each step and the round numbers of the turns log; no
 * percentages and no move codes. Null when the report gives no honest line: on an incomplete report only a Proven mate
 * line and a stalemate line, facts about one move, show; a clean verdict, a stretch and a turning point do not.
 */
export function whatIfLine(report: WhatIfReport, history: readonly Entry[], card = false, outcome: 'win' | 'loss' | 'draw' = 'loss'): string | null {
  const verdict = report.verdict;
  if (verdict.kind === 'clean') return report.complete && verdict.confidence === 'Clear' ? 'What if? No single move turned the game.' : null;
  if (verdict.kind === 'turningStretch') {
    if (!report.complete) return null; // with part of the turns graded, the stretch and its rounds change from run to run
    if (outcome !== 'loss') return null; // a won or drawn game did not turn against the player
    const from = roundOf(history, verdict.plies[0]), to = roundOf(history, verdict.plies.at(-1)!);
    const turned = verdict.confidence === 'Likely' ? 'probably turned' : 'slowly turned';
    return from === to ? `What if? Round ${from} ${turned} the game.` : `What if? Rounds ${from} to ${to} ${turned} the game.`;
  }
  const grade = verdict.grade, entry = history[grade.ply];
  if (!entry) return null;
  const round = roundOf(history, grade.ply);
  const played = sentence(entry.pos, entry.move, false, card);
  const best = grade.bestMove ? sentence(entry.pos, grade.bestMove, false, card) : '';
  const better = best && played.length + best.length <= WHAT_IF_PAIR_CHARS ? ` Better: ${best}` : '';
  const step = played ? ` ${played}` : '';
  if (verdict.confidence === 'Proven' && verdict.tag === 'allowedMate') return `What if? Round ${round}:${step} Bot Brain then had a forced checkmate.${better}`;
  // The missed-mate line shows no played step, so only the better step counts against the budget.
  if (verdict.confidence === 'Proven' && verdict.tag === 'missedMate') return `What if? Round ${round}: you had a forced checkmate.${best && best.length <= WHAT_IF_PAIR_CHARS ? ` Better: ${best}` : ''}`;
  if (verdict.tag === 'stalemateBlunder') return `What if? Round ${round}:${step} That gave a stalemate in a winning game.${better}`;
  if (outcome !== 'loss' || !report.complete) return null; // a won or drawn game did not turn against the player; ungraded turns may hold a worse one
  const turned = verdict.confidence === 'Likely' ? 'probably turned' : 'turned';
  return played ? `What if? Round ${round} ${turned} the game:${step}${better}` : `What if? Round ${round} ${turned} the game.${better}`;
}

/** One coach for one game. Each call is safe after `stop()`. */
export interface CoachHost {
  readonly game: Game;
  /** Bot Brain thinks (true) or its think loop ended (false). Idempotent: every place that cancels Bot Brain may release it. */
  hold(on: boolean): void;
  /** A player turn entered the history: grade it in the background. */
  committed(): void;
  /** A tap or a staged step: the background slice yields. */
  interact(): void;
  /** The game ended: the report, at most `maxRevealMs` of page-thread grading; null when the coach has not loaded. Stops the host. */
  reveal(): WhatIfReport | null;
  /** Ends the coach and its worker. */
  stop(): void;
}

/**
 * The coach of one game: its own Engine and worker (never Bot Brain's), with no page-thread fallback; a preempt keeps
 * the worker (its late answer is dropped). `bot` is Bot Brain's engine, which the seam names; the page holds the coach
 * through `hold` instead of the seam's `thinkWithPreemption`.
 */
export function createCoachHost(
  game: Game,
  player: Color,
  bot: Pick<Engine, 'think'>,
  load: () => Promise<typeof import('../../ai/what-if-coach')> = () => import('../../ai/what-if-coach'),
): CoachHost {
  const worker = new Engine({ waitReady: true, workClock: true, inline: false });
  let seam: BrowserCoachSeam | null = null, held = false, stopped = false;
  void load().then(coach => {
    if (stopped) return;
    coach.warmCoachSearch();
    worker.prepare(game); // the coach worker loads now, not in the short wait after Bot Brain's last think
    seam = coach.createBrowserCoachSeam(bot, { ...COACH_OPTIONS, runner: coach.createEngineCoachRunner(worker, game, { keepWorker: true }) });
    if (held) seam.hold(true);
    seam.onMoveCommitted(game, player);
  }).catch(() => { /* No coach: the result card shows no line. */ });
  const host: CoachHost = {
    game,
    hold(on) { held = on; seam?.hold(on); },
    committed() { seam?.onMoveCommitted(game, player); },
    interact() { seam?.onPlayerInteract(); },
    reveal() {
      const report = seam?.reveal(game, player) ?? null;
      host.stop();
      return report;
    },
    stop() {
      if (stopped) return;
      stopped = true; held = false;
      seam?.hold(false); seam?.dispose(); seam = null;
      worker.dispose(); // dispose cancels the runner only for a slice in flight, and the runner keeps its worker
    },
  };
  return host;
}
