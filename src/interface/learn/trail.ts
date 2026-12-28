import { CAMPAIGN, CAMPAIGN_ACTS } from '../../puzzles/campaign';
import { firstState, isComplete, loadLearn, nextIndex, recordSolve, type LearnState } from '../../puzzles/campaign-store';
import { beastSeal, SEAL_COUNT } from '../play/seals';

export const TOTAL = CAMPAIGN.length;
export const solvedCount = (s: LearnState) => CAMPAIGN.filter(step => s.solved.includes(step.puzzle.id)).length;

const order = CAMPAIGN.map((_, i) => i);
const { last } = CAMPAIGN_ACTS[0];
// A player who has shot the Queen meets a new piece. The diagonal shot returns at the end of the act.
// Only the display order changes. Links, puzzle IDs and the existing twenty-puzzle save stay the same.
const afterShot = [...order.slice(1, last + 1), 0, ...order.slice(last + 1)];

export function puzzleOrder(earned = 0) { return earned ? afterShot : order; }
export function mapTarget(s: LearnState, earned = 0) {
  if (!earned) return isComplete(s) ? 0 : nextIndex(s);
  return afterShot.find(i => !s.solved.includes(CAMPAIGN[i].puzzle.id)) ?? afterShot[0];
}

export function isOpen(s: LearnState, index: number, earned = 0) {
  return index >= 0 && index < TOTAL &&
    (s.solved.includes(CAMPAIGN[index].puzzle.id) || index <= nextIndex(s) || index === mapTarget(s, earned));
}

/** The Beast's three captures are already in the campaign. Count the other two seals once each. */
export function puzzleScore(s: LearnState, earned?: number) {
  const extra = Number(!!earned) + Number(earned === SEAL_COUNT);
  const wins = solvedCount(s) + extra;
  const total = TOTAL + (earned === undefined ? 0 : SEAL_COUNT - 1);
  return { wins, total, tag: `${wins}/${total}` };
}

/** One fixed path. A host with no opening boards still uses the twenty campaign links. */
export function actTrail(act: typeof CAMPAIGN_ACTS[number], earned?: number): (number | 'queen' | 'trap')[] {
  const steps = puzzleOrder(earned === undefined ? 0 : SEAL_COUNT).slice(act.first, act.last + 1);
  if (earned === undefined || act.n !== 1) return steps;
  return ['queen', steps[0], 'trap', ...steps.slice(1)];
}

/** The open book counts the three opening boards. Saved links keep their campaign indices. */
export const practiceNumber = (index: number) => CAMPAIGN_ACTS.flatMap(act => actTrail(act, 0)).indexOf(index) + 1;

/** A previous campaign save may already include the Beast. Never demand the same win twice. */
export function nextOpeningPuzzle(s: LearnState, earned: number) {
  if (earned === 0) return 0;
  if (earned === 1 && !s.solved.includes(CAMPAIGN[1].puzzle.id)) return 1;
  return earned < SEAL_COUNT ? 2 : null;
}

/** The first act has no puzzle left on its path: the three opening boards and its campaign puzzles. */
export function firstActSolved(earned: number, s = loadLearn()) {
  return earned === SEAL_COUNT && !!s && actTrail(CAMPAIGN_ACTS[0]).every(i => typeof i !== 'number' || s.solved.includes(CAMPAIGN[i].puzzle.id));
}

/** Credit a completed seal only while the campaign still uses the same puzzle and solution. */
export function creditBeast(state: LearnState, earned: number, now: Date) {
  const p = CAMPAIGN[1]?.puzzle;
  if (earned < 2 || !p || p.id !== 'tc-a2-beast-three-in-a-row' || state.solved.includes(p.id)
    || p.fen !== beastSeal.fen || p.turns !== 1 || p.goal !== 'mate-in-1' || Object.keys(p.rules).length
    || p.solutionLans.length !== 1 || p.solutionLans[0] !== beastSeal.turns[0]) return state;
  return recordSolve(state, p.id, now);
}

export function storedTrail(earned: number) {
  const state = loadLearn() ?? firstState();
  if (!earned && !state.solved.length) return;
  const progress = creditBeast(state, earned, new Date());
  return { ...puzzleScore(progress, earned), done: earned === SEAL_COUNT && isComplete(progress),
    beast: progress.solved.includes(CAMPAIGN[1].puzzle.id) };
}
