/** The right dial of the clock on the decree of a match lost on time: the time of the King who won. The picture has 5:00 there; a match of three minutes says 3:00. Dot for dot in the digits of the picture. */
const DIAL = [122, 79, 32, 11] as const, GROUND = '#eee9dc', INK = '#10142c';
const DIGITS = [
  '.XXXXX.|XXXXXXX|XX...XX|XX...XX|XX...XX|XX...XX|XX...XX|XX...XX|XXXXXXX|.XXXXX.', '...XX..|..XXX..|.XXXX..|...XX..|...XX..|...XX..|...XX..|...XX..|.XXXXXX|.XXXXXX',
  '.XXXXX.|XXXXXXX|XX...XX|.....XX|....XXX|..XXXX.|.XXX...|XX.....|XXXXXXX|XXXXXXX', '.XXXXX.|XXXXXXX|XX...XX|.....XX|...XXX.|...XXXX|.....XX|XX...XX|XXXXXXX|.XXXXX.',
  '....XXX|...XXXX|..XX.XX|.XX..XX|XX...XX|XXXXXXX|XXXXXXX|.....XX|.....XX|.....XX', 'XXXXXXX|XXXXXXX|XX.....|XXXXXX.|XXXXXXX|.....XX|.....XX|XX...XX|XXXXXXX|.XXXXX.',
  '.XXXXX.|XXXXXXX|XX.....|XXXXXX.|XXXXXXX|XX...XX|XX...XX|XX...XX|XXXXXXX|.XXXXX.', 'XXXXXXX|XXXXXXX|.....XX|....XX.|....XX.|...XX..|...XX..|..XX...|..XX...|..XX...',
  '.XXXXX.|XXXXXXX|XX...XX|XX...XX|.XXXXX.|XXXXXXX|XX...XX|XX...XX|XXXXXXX|.XXXXX.', '.XXXXX.|XXXXXXX|XX...XX|XX...XX|XX...XX|XXXXXXX|.XXXXXX|.....XX|XXXXXXX|.XXXXX.',
].map(rows => rows.split('|'));
/** `x`, `y`: the corner of the picture. Nothing for a time that it says already, or that is no time. */
export function setDial(pen: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>, [x, y]: readonly [number, number], time: string): void {
  if (!/^\d{1,2}:\d\d$/.test(time) || time === '5:00') return; const narrow = time.length > 4, wide = narrow ? 6 : 7, gap = narrow ? 1 : 2, all = (time.length - 1) * wide + 2 + (time.length - 1) * gap;
  const [left, top, w, h] = DIAL; pen.fillStyle = GROUND; pen.fillRect(x + left, y + top, w, h); pen.fillStyle = INK; let at = x + left + Math.round((w - all) / 2);
  for (const sign of time) {
    if (sign === ':') { for (const row of [3, 7]) pen.fillRect(at, y + top + 1 + row, 2, 2); at += 2 + gap; continue; }
    // Two digits before the points: each loses its middle column.
    DIGITS[Number(sign)].forEach((row, v) => [...row].filter((_, u) => !narrow || u !== 3).forEach((on, u) => { if (on === 'X') pen.fillRect(at + u, y + top + 1 + v, 1, 1); })); at += wide + gap;
  }
}
