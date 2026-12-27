/** THE HANDS of the two clocks (clock.ts), drawn dot by dot as in the approved film: a steel shaft, its shadow on the porcelain, and a crescent of light behind the tip. The film has 30 drawings a second; `frame` counts them. */
export const HANDS = [{ x: 243, y: 334, short: 76, long: 9, turns: 60 }, { x: 481, y: 331, short: 16, long: 38, turns: 45 }] as const;
export const REACH = 76;
const WIDE = 2 * REACH + 1, ROUND = Math.PI * 2;
type Colour = readonly [number, number, number];
const hex = (text: string): Colour => [0, 2, 4].map(i => parseInt(text.slice(i, i + 2), 16)) as unknown as Colour;
const between = (u: number, at: readonly number[], to: readonly number[]) => { let i = 1; while (i < at.length - 1 && u > at[i]) i++; const part = Math.max(0, Math.min(1, (u - at[i - 1]) / (at[i] - at[i - 1]))); return to[i - 1] + (to[i] - to[i - 1]) * part; };
const LONG = { reach: 69, at: [0, 12, 23, 50, 59, 65, 69], wide: [5.4, 4.7, 3.6, 3, 4.4, 2.7, 1.2], body: hex('15284c'), line: hex('b9dcff'), tip: hex('eafaff'), bead: 2.15, tail: .79 };
const SHORT = { reach: 49, at: [0, 14, 23, 32, 40, 47, 49], wide: [6.7, 5.4, 5.2, 7.6, 5.9, 2.7, 1.2], body: hex('19274a'), line: hex('eeb457'), tip: hex('ffe998'), bead: 3.5, tail: .61 };
const RIM = hex('050c27'), LIT = hex('39517c'), SHADE = [70, 81, 115] as const, TRAIL = ([[6.5, -1, 1, 'f7d792'], [4.7, 0, .94, 'ffb83d'], [3, 0, .87, 'ffe979'], [1.8, 0, .76, 'fffff1'], [1.15, -7.5, .44, 'fff9cb']] as const).map(([w, off, part, c]) => ({ w, off, part, c: hex(c) }));
const mod = (a: number) => ((a % ROUND) + ROUND) % ROUND;
type Hand = typeof LONG & { sin: number; cos: number; angle: number };
/** The colour of the shaft on a dot, or none. */
function shaft(hand: Hand, x: number, y: number): Colour | undefined {
  const u = x * hand.sin - y * hand.cos, v = x * hand.cos + y * hand.sin, far = hand.reach; if (u < 0 || u >= far + .25) return undefined;
  const wide = between(u, hand.at, hand.wide), side = Math.abs(v); if (side > wide) return undefined;
  if (side + .55 * Math.abs(u - far + 10) < hand.bead) return hand.tip;
  if (side < 1.2 && u > 15 && u < far - 12) return hand.line;
  if (v >= 0 && v < wide - 1.5 && u < far - 4) return LIT;
  return side < wide - 1.3 && u < far - 2 ? hand.body : RIM;
}
function trail(hand: Hand, r: number, a: number): Colour | undefined {
  const t = mod(hand.angle - a) / hand.tail; if (t >= 1) return undefined; let out: Colour | undefined;
  for (const { w, off, part, c } of TRAIL) if (t < part && Math.abs(r - (hand.reach - 4.5) - off) < Math.max(1, w * Math.max(0, 1 - t / part) ** .64)) out = c;
  return out;
}
const plates: (Uint8ClampedArray | undefined)[] = [];
/** The face of one clock with its two hands at a drawing of the film. `from`: the picture begins on this dot of the window (a phone). */
export function sweep(clock: number, frame: number, hall: HTMLImageElement, from: readonly [x: number, y: number] = [0, 0]): ImageData | undefined {
  const { short, long, turns } = HANDS[clock], cx = HANDS[clock].x - from[0], cy = HANDS[clock].y - from[1];
  const plate = plates[clock + (from[0] ? 2 : 0)] ??= (() => { const copy = document.createElement('canvas'); copy.width = copy.height = WIDE; const pen = copy.getContext('2d')!; pen.drawImage(hall, REACH - cx, REACH - cy); return pen.getImageData(0, 0, WIDE, WIDE).data; })();
  return new ImageData(paintHands(plate, [{ ...SHORT, ...turn((frame + short) / 90) }, { ...LONG, ...turn((frame + long) / turns) }]), WIDE, WIDE);
}
const turn = (part: number) => { const angle = ROUND * (part % 1); return { angle, sin: Math.sin(angle), cos: Math.cos(angle) }; };
function paintHands(plate: Uint8ClampedArray, hands: readonly Hand[]): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(plate);
  for (let y = -REACH; y <= REACH; y++) for (let x = -REACH; x <= REACH; x++) {
    const r = Math.hypot(x, y); if (r > 75) continue; const at = ((y + REACH) * WIDE + x + REACH) * 4, a = Math.atan2(x, -y); let steel: Colour | undefined, dark = 0, light: Colour | undefined;
    for (const hand of hands) { steel = shaft(hand, x, y) ?? steel; if (shaft(hand, x, y - 3)) dark++; light = trail(hand, r, a) ?? light; }
    const top = steel ?? light; if (top) { out[at] = top[0]; out[at + 1] = top[1]; out[at + 2] = top[2]; }
    if (!steel) for (; dark; dark--) for (let i = 0; i < 3; i++) out[at + i] += (SHADE[i] - out[at + i]) * 125 / 255;
  }
  return out;
}
/** For a test: the hands of a drawing on a white face. */
export const drawnHands = (clock: number, frame: number) => { const { short, long, turns } = HANDS[clock]; return paintHands(new Uint8ClampedArray(WIDE * WIDE * 4).fill(255), [{ ...SHORT, ...turn((frame + short) / 90) }, { ...LONG, ...turn((frame + long) / turns) }]); };
