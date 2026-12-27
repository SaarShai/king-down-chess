/** One wind for the whole picture. A gust enters on the left and in the distance, and reaches each thing at its own time. */
interface Gust { at: number; power: number }
const RISE = 380, HOLD = 650, FALL = 2300;
/** Milliseconds from the far sky to the player, and from the left side to the right side. */
export const NEAR = 850, ACROSS = 900;

const ease = (v: number) => (v = Math.min(1, Math.max(0, v))) * v * (3 - 2 * v);

export class Wind {
  private gusts: Gust[] = [];
  /** Start a gust. Two gusts close together add up, but never to more than 1. */
  blow(now: number, power: number): void {
    this.gusts = this.gusts.filter(g => now - g.at < RISE + HOLD + FALL + NEAR + ACROSS);
    if (this.gusts.length < 4) this.gusts.push({ at: now, power });
  }
  /** The wind at a place: `x` from left (0) to right (1), `near` from the sky (0) to the player (1). It is never quite still. */
  at(now: number, x: number, near: number): number {
    let sum = .1 + .06 * Math.sin(now / 1900 - x * 2.2) + .04 * Math.sin(now / 730 - x * 5);
    for (const g of this.gusts) {
      const t = now - g.at - near * NEAR - x * ACROSS;
      if (t > 0) sum += g.power * ease(t / RISE) * (1 - ease((t - RISE - HOLD) / FALL));
    }
    return Math.min(1, sum);
  }
}

/** A thing with weight follows the wind late and swings past it. */
export class Spring {
  value = 0;
  private speed = 0;
  constructor(private readonly tight: number, private readonly damp: number) {}
  follow(goal: number, ms: number): number {
    for (let left = Math.min(ms, 250); left > 0; left -= 8) {
      const dt = Math.min(8, left) / 1000;
      this.speed += ((goal - this.value) * this.tight ** 2 - 2 * this.damp * this.tight * this.speed) * dt;
      this.value += this.speed * dt;
    }
    return this.value;
  }
}
