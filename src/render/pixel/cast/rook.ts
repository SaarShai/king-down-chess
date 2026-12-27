import { colorOf, R, typeOf, type Move } from '../../../rules/engine';
import type { CastPlayer } from './clips';

/** One choice per voluntary move, before its clock starts. Each army opens with a run.
 * Only the board remembers this choice. A push, a return or a missing sheet spends no turn. */
export class RookRuns {
  private readonly walkNext = [false, false];

  choose(code: number, move: Move, player: CastPlayer | undefined): boolean {
    if (!player || typeOf(code) !== R || move.captures.length || move.castle || move.swap || move.shove || move.pushes || move.drop !== undefined || move.selfRemove) return false;
    if (move.power && !['haste', 'rally', 'strike', 'mimic'].includes(move.power)) return false;
    const dx = Math.abs((move.to & 7) - (move.from & 7)), dy = Math.abs((move.to >> 3) - (move.from >> 3)), squares = Math.max(dx, dy);
    if (squares < 2 || dx && dy && dx !== dy || !player.has(`step-run-${squares}`)) return false;
    const side = colorOf(code);
    this.walkNext[side] = !this.walkNext[side];
    return this.walkNext[side];
  }
}
