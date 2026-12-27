// The Rook's long arm for any distance, dot for dot as in the approved film: his fist reaches the one he hits, however far, and he pulls himself along
// the arm. No picture and no board in here. The parts are cells of his film sheet, as numbers of colours. Places count from his foot, x along his look, y down.
type Pair = readonly [number, number];
type Four = readonly [number, number, number, number];
interface Drawing { at: number; pictures: { at: number; body: string; fist: string }[]; corner: Pair; cut: Pair; hold: Pair; seat: Four; band: Pair }
export interface ArmData {
  square: number; rim: number; stamps: number[]; share: number[]; width: number[]; drawings: Record<string, Drawing>; stones: string[]; rows: [number[], number, number][]; uneven: number[]; light: number[];
  seams: Record<string, [number, number, number]>; knuckle: Record<string, [number, number, number]>; joints: Record<string, [number, number, number][]>;
  /** The number of the dark outline, and the cell of each part. */ ink: number; cells: Record<string, number>;
}
export interface Part { w: number; h: number; n: Uint8Array }
export interface Drawn extends Part { x: number; y: number }

/** A half goes to the even number, as in the painters' own program. */
export const round = (v: number): number => { const f = Math.floor(v), r = v - f; return r > .5 || r === .5 && f % 2 ? f + 1 : f; };
const at = (data: ArmData, t: number) => { let i = 0; while (i + 2 < data.stamps.length && data.stamps[i + 1] <= t) i++; return i; };
/** How much of the way he has made. */
const share = (data: ArmData, t: number) => { const i = at(data, t), { stamps, share: s } = data; return s[i] + (s[i + 1] - s[i]) * (t - stamps[i]) / (stamps[i + 1] - stamps[i]); };
/** Where his foot is, and how wide the shade under his body is. */
export const armFoot = (data: ArmData, t: number, d: number) => ({ x: round(d * share(data, t)), wide: data.width[at(data, t)] });

type Piece = readonly [name: string, x: number, y: number];
/** The parts of the arm at `t` ms over `d` dots, from behind to front. */
function pieces(data: ArmData, parts: (name: string) => Part, t: number, d: number) {
  const n = at(data, t), i = n + 10, one = data.drawings[i], now = n > 1 && n < 8 ? one.at : t, pick = [...one.pictures].reverse().find(p => p.at <= t) ?? one.pictures[0];
  const x = one.corner[0] + round((d - data.square) * share(data, now)), y = one.corner[1], [j, top] = one.cut; let dx: number, dy = 0;
  if (i < 12) dx = Math.max(0, round((d - data.square) * Math.max(0, (now - 316) / 44))) - (i === 11 ? 9 : 0);
  else if (i < 16) { dx = d - data.square + [12, 16, 26, 33][i - 12]; dy = i === 15 ? -3 : 0; }
  else { dx = d - data.square + data.rim - one.hold[0] - x; dy = -y - one.hold[1]; }
  const list: Piece[] = [], middle = (stone: number, px: number, py: number) => { const { w, h } = parts(data.stones[stone]); list.push([data.stones[stone], x + px - (w >> 1), y + py - (h >> 1)]); };
  if (!dx && !dy) { list.push([pick.body, x, y], [pick.fist, x + j, y + top]); return { list, whole: true, i, middle }; }
  const [a, b, c, k] = one.seat, x0 = x + a, y0 = y + b, x1 = x + c + dx, y1 = y + k + dy;
  if ((dx > 0 || dy > 0) && x1 > x0 + 1) for (const [row, [order, rise, add]] of data.rows.entries()) {
    let from = x1 + add;
    for (let m = 0; from > x0 + 1; m++) {
      const s = m % order.length, stone = data.stones[order[s]], { w, h } = parts(stone), xx = from - w;
      const u = Math.min(1, Math.max(0, (xx + w * .5 - x0) / (x1 - x0))), yy = round(y0 + (y1 - y0) * u) - (h >> 1) + rise + data.uneven[(m + row * 3) % data.uneven.length];
      if (row !== 1 || xx >= x0 - 5) list.push([row === 0 || row === 1 && !data.light.includes(s) ? `${stone}-low` : stone, xx, yy]);
      from = xx + 4;
    }
  }
  list.push([pick.body, x, y], [pick.fist, x + j + dx, y + top + dy]);
  if (data.seams[i]) { const [px, py, stone] = data.seams[i]; middle(stone, px, py); }
  if (data.knuckle[i]) { const [stone, px, py] = data.knuckle[i]; list.push([data.stones[stone], x + px, y + py]); }
  return { list, whole: false, i, middle };
}
/** The drawing at `t` ms (330 to 819) when the one he hits stands `d` dots away: its left upper corner from his foot, and its numbers. */
export function arm(data: ArmData, parts: (name: string) => Part, t: number, d: number): Drawn {
  const { list, whole, i, middle } = pieces(data, parts, t, d);
  const box = () => { let l = Infinity, r = -Infinity, o = Infinity, u = -Infinity; for (const [name, px, py] of list) { const { w, h } = parts(name); l = Math.min(l, px); r = Math.max(r, px + w); o = Math.min(o, py); u = Math.max(u, py + h); } return { x: l, y: o, w: r - l, h: u - o }; };
  type Put = Part & { px: number; py: number };
  // Each part gets the dark ink where the edge of the whole arm lies on it, before the next one covers it.
  const edged = (drawn: Put[]): Put[] => {
    const b = box(), W = b.w + 2, mask = new Uint8Array(W * (b.h + 2));
    for (const { w, h, n, px, py } of drawn) for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) if (n[q * w + p]) mask[(py - b.y + 1 + q) * W + px - b.x + 1 + p] = 1;
    return drawn.map(({ w, h, n, px, py }) => { const own = n.slice(); for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) { const m = (py - b.y + 1 + q) * W + px - b.x + 1 + p; if (n[q * w + p] && !(mask[m - 1] && mask[m + 1] && mask[m - W] && mask[m + W])) own[q * w + p] = data.ink; } return { w, h, n: own, px, py }; });
  };
  const put = (from: Piece[]): Put[] => from.map(([name, px, py]) => ({ ...parts(name), px, py }));
  let drawn = put(list); if (!whole) drawn = edged(drawn);
  if (data.joints[i]) { const before = list.length; for (const [px, py, stone] of data.joints[i]) middle(stone, px, py); drawn = edged([...drawn, ...put(list.slice(before))]); }
  const { x, y, w, h } = box(), n = new Uint8Array(w * h);
  for (const p of drawn) for (let r = 0; r < p.h; r++) for (let c = 0; c < p.w; c++) if (p.n[r * p.w + c]) n[(p.py - y + r) * w + p.px - x + c] = p.n[r * p.w + c];
  return { x, y, w, h, n };
}
/** The shade of the arm on the floor: the first column from his foot, and for each column how many dots above and below the line of his foot. */
export function armShade(data: ArmData, { x, y, w, h, n }: Drawn, t: number, d: number): { x: number; half: number[] } | undefined {
  const { x: g, wide } = armFoot(data, t, d), [low, high] = data.drawings[at(data, t) + 10].band, half: number[] = []; let first: number | undefined, last = -Infinity;
  for (let c = 0; c < w; c++) {
    let count = 0; for (let r = Math.max(0, -high - y); r < Math.min(h, -low - y); r++) if (n[r * w + c]) count++;
    half.push(x + c >= g && count ? Math.min(4, Math.max(1, Math.floor((count + 4) / 7))) : 0);
    if (half[c]) { first ??= c; last = c; }
  }
  return first === undefined || Math.abs(x + last - g) < (wide >> 1) - 2 ? undefined : { x: x + first, half: half.slice(first, last + 1) };
}
