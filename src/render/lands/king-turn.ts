import { still } from '../../interface/motion/play';

/** A draft, even one that would end the turn, is still yours. A live online
 * reply can be on the board after your next hand is already available. */
export function lightSide(data: DOMStringMap) {
  if (data.state === 'result' || data.moment !== undefined || data.lookPast !== undefined) return 'off';
  return data.tray === 'wait' || data.liveReply !== undefined ? 'rival' : 'own';
}

const CROSS = 360;
const DOWN = 5, OPEN = 32, TICK = 1000 / 60;

/** One clock for both portraits. Only the change of side starts a crossing.
 * The wheel keeps turning at the top. It never has to unwind on End turn. */
export class KingTurn {
  private start = -CROSS;
  private duration = 0;
  private deadline = 0;
  private from: number;
  constructor(private away: boolean) { this.from = Number(away); }

  set(away: boolean, now: number, instant = false): void {
    if (!instant && away === this.away) return;
    const current = this.at(now);
    // If a tap skips the reply, finish the return inside the same 400 ms.
    // A reversal never gives two dim portraits a second full crossing.
    if (!current.moving) this.deadline = now + 400;
    this.from = instant ? Number(away) : current.rival;
    const distance = Math.abs(Number(away) - this.from);
    this.duration = Math.min(distance * CROSS, Math.max(0, this.deadline - now));
    this.start = now;
    this.away = away;
  }

  at(now: number) {
    const elapsed = Math.max(0, now - this.start), moving = elapsed < this.duration;
    const target = Number(this.away);
    const rival = moving ? this.from + (target - this.from) * elapsed / this.duration : target;
    const level = 1 - rival;
    const spin = this.away ? 0 : Math.max(0, elapsed - this.duration) / TICK;
    const tick = Math.round(DOWN + (OPEN - DOWN) * level + spin);
    // A gesture can settle after the light has crossed. Keep its start on
    // this same clock, including when the other portrait observed the turn first.
    return { rival, level, tick, moving, elapsed, duration: this.duration, shortened: this.duration < CROSS };
  }
}

const turns = new WeakMap<HTMLElement, KingTurn>();
export function turnOf(game: HTMLElement): KingTurn {
  const side = lightSide(game.dataset), away = side === 'rival';
  let turn = turns.get(game);
  if (!turn) { turn = new KingTurn(away); turns.set(game, turn); }
  turn.set(away, performance.now(), side === 'off' || still());
  return turn;
}

/** Add the two weighted pictures on transparent paper. A normal overdraw
 * lets the sky show through solid armour halfway through the change. */
export function mixPoses(pen: CanvasRenderingContext2D, rest: CanvasImageSource, awake: CanvasImageSource, light: number): void {
  pen.clearRect(0, 0, pen.canvas.width, pen.canvas.height);
  pen.save();
  pen.globalAlpha = 1 - light;
  pen.drawImage(rest, 0, 0);
  pen.globalCompositeOperation = 'lighter';
  pen.globalAlpha = light;
  pen.drawImage(awake, 0, 0);
  pen.restore();
}
