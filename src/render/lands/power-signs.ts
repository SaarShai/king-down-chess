import { inkBox } from './sword-grid';
/** The signs of the powers beside the name of the King opposite, in dots of the painting (sword.ts). The bolt is the sign of Strike and nothing else.
 * Flight has the wing of the halls: the same outline from the lower left to the upper right and the same light upper edge, in dots of one size, and parted into its feathers so that it reads as a wing. */
const WING = [
  '....................##',
  '.................#####',
  '..............########',
  '...........##########.',
  '.........###########..',
  '.......###########....',
  '......#########.......',
  '.....########......###',
  '....########...######.',
  '...########.########..',
  '...################...',
  '..##############......',
  '..##########..........',
  '..########......###...',
  '..#######..######.....',
  '.##############.......',
  '.############.........',
  '.########.............',
  '######................',
  '####..................',
  '##....................',
] as const;
/** `x`: its left edge, `y`: the middle of the line of letters. It returns the room that it takes. */
export function wing(g: CanvasRenderingContext2D, x: number, y: number, dull: boolean): number {
  const top = y - 11, on = (u: number, v: number) => WING[v]?.[u] === '#', each = (ink: string, dx: number, dy: number, which: (u: number, v: number) => boolean = on) => {
    g.fillStyle = ink; WING.forEach((row, v) => { for (let u = 0; u < row.length; u++) if (which(u, v)) inkBox(g, x + u + dx, top + v + dy, 1, 1); });
  };
  // Its dark edge and its shade are those of the bolt.
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 2], [-1, 2], [0, 3]]) each('#2e1624', dx, dy);
  each(dull ? '#aca6ad' : '#ffc354', 0, 0);
  each(dull ? '#8b8590' : '#e98a2c', 0, 0, (u, v) => on(u, v) && !on(u, v + 1));
  each(dull ? '#d9d4d6' : '#fff3c4', 0, 0, (u, v) => on(u, v) && !on(u, v - 1));
  return 32;
}
