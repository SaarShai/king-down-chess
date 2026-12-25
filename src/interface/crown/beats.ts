import { layer, type Animate } from './camera';

export const strike = 1300, impact = 2250, bounce = impact - 76 + 635 * .62, title = 3370;

// Keep the full stereo room until the gate closes, including the slower defeat
// and six time constants of the brass release after the crest lands.
export const echoes = { impact: .75, victory: 2 };

/** A second mate in this visit plays a shorter reprise. No saved state. */
export function endingPace(won: boolean, fast: boolean, repeat: boolean) {
  const pace = fast ? (repeat ? .54 : .66) : (repeat ? .74 : 1);
  return pace * (won ? 1 : 1.05);
}

/** Two showers of hot flakes, each with its own origin and direction. All motion is finite. */
export function shower(parent: HTMLElement, animate: Animate, when: number, count: number, lift: boolean) {
  const radius = Math.min(innerWidth, innerHeight);
  for (let i = 0; i < count; i++) {
    const chip = layer(parent, 'flake'), angle = i * 2.39996;
    const length = radius * (.22 + .59 * (i % 9) / 8);
    const x = Math.cos(angle) * length, y = Math.sin(angle) * length * .75;
    const path = (t: number) => `translate(${x * t}px,${y * t + (lift ? -1 : 1) * radius * .32 * t * t}px) rotate(${angle * 57 + t * 270}deg) scale(${.45 + i % 5 * .27})`;
    animate(chip, [
      { transform: path(0), opacity: 0 }, { opacity: 1, offset: .05 },
      { transform: path(.69), opacity: .95, offset: .36 }, { transform: path(1), opacity: 0 },
    ], when + i * 6, 640 + i % 7 * 110);
  }
}
