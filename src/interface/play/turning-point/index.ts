/**
 * After a lost Bot match: the one turn that cost it. The search starts when the result stands, in a worker of its own, and the
 * page does not wait for it. With no sure turn the page stays as it was. main.ts shows the turn on the board and starts the
 * match again from it.
 */
import { Engine, type Game } from '../../../game';
import type { Color } from '../../../rules/engine';
import { findMoment, matchUntil, type Moment, type Think } from './moment';
import { wayOut } from '../way-out';

/** `stop`: the stop of Look back where the turn has been played. `moves`: the match before the turn. */
export interface CostlyTurn { stop: number; line: string; moves: string[] }

/** The answer of the last match: the page can draw its result again. */
let known: { source: Game; length: number; turn: Promise<CostlyTurn | null> } | null = null;

type Review = Pick<Moment, 'start' | 'step' | 'text'>;

/** A single result action. Keep the existing review when it finds a decisive move. */
export async function reviewLoss(source: Game, player: Color, think: Think, live: () => boolean, resigned?: Color | null): Promise<Review | null> {
  if (source.status === 'playing' ? resigned !== player : source.status !== 'checkmate' || source.pos.turn !== player) return null;
  const moment = await findMoment(source, player, 'loss', think, live);
  if (moment || !live()) return moment;
  const chance = await wayOut(source, { kind: 'bot', player, resigned, current: live }, think);
  if (!chance) return null;
  return { start: chance.from, step: chance.step, text: chance.line };
}

/** A phone that needs longer than this keeps the page as it is, and its battery. */
const LIMIT = 30_000;
/** It waits until the result has settled. On a busy phone the code of the worker can still load too late, so one more try follows. */
async function search(source: Game, player: Color, live: () => boolean, resigned?: Color | null): Promise<Review | null> {
  await new Promise(resolve => { setTimeout(resolve, 1000); });
  const end = performance.now() + LIMIT, going = () => live() && performance.now() < end;
  for (let tries = 0; tries < 2 && going(); tries++) {
    const engine = new Engine({ waitReady: true, workClock: true, inline: false });
    try { return await reviewLoss(source, player, (pos, opts) => engine.think(source, opts, pos), going, resigned); } catch { /* The next try, or no turn. */ } finally { engine.dispose(); }
  }
  return null;
}

export function costlyTurn(source: Game, player: Color, live: () => boolean,
  { find = search, resigned }: { find?: typeof search; resigned?: Color | null } = {}): Promise<CostlyTurn | null> {
  if (known?.source === source && known.length === source.history.length) return known.turn;
  const { length } = source.history, turn = find(source, player, live, resigned).then(moment => {
    const again = moment && matchUntil(source, moment.start);
    return again ? { stop: moment.step + 1, line: moment.text, moves: again.history.map(({ lan }) => lan) } : null;
  });
  known = { source, length, turn };
  // A search that its page left can still find the turn when the page comes back.
  void turn.then(found => { if (!found && known?.turn === turn) known = null; }, () => { known = null; });
  return turn;
}
