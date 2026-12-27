import type { Sheet } from './painted';
import type { Dot, Ground, Signs, Square } from './signs';


export function inPool({ width, height, data: own }: Sheet, feet: readonly Dot[]): Sheet {
  const data = own.slice(), [x, y] = [0, 1].map(k => Math.round(feet.reduce((sum, foot) => sum + foot[k], 0) / Math.max(1, feet.length)));
  for (let v = 0, i = 0; v < height; v++) for (let u = 0; u < width; u++, i += 4) {
    if (own[i + 3] < 128) continue;
    const dx = u - x, dy = v - y, dark = Math.min(1, ((dx + dy * .16) / 245) ** 2 + (dy / 241) ** 2) * .39, warm = .22 * Math.max(0, 1 - (dx / 154) ** 2 - (dy / 208) ** 2) ** 2;
    for (let k = 0; k < 3; k++) { const shade = own[i + k] + ([11, 34, 59][k] - own[i + k]) * dark; data[i + k] = Math.round(shade + ([255, 241, 180][k] - shade) * warm); }
  }
  return { width, height, data };
}

const rgb = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)), ramp = (hexes: string) => hexes.split(' ').map(hex => rgb(`#${hex}`));
/** The King in check is red with four corners, the piece that gives check is gold with four, and a piece that shuts his ways out has two. `part`: how much of the stone takes the colour, of 255. */
const ROLES = {
  king: { part: 192, arm: 16, wide: 7, inks: ramp('430d24 78162c b01d32 db2a2e ef4031 fe5835 ff743f ff9153 ffaf70'), corner: ramp('320d21 fd382b ffbb87') },
  attacker: { part: 153, arm: 13, wide: 6, inks: ramp('542039 873821 ab511e d67718 ef9123 ffb429 ffd449 ffe891 fff4bf'), corner: ramp('391524 ffa526 fff7b9') },
  guard: { part: 148, arm: 15, wide: 5, inks: ramp('482334 693125 884326 ab5624 ce7120 e5992a f9bd4c ffdc78 ffe9ae'), corner: ramp('361621 ef8923 ffe78b') },
  /** The square of a wrong move is red for a moment, without corners. */
  miss: { part: 178, arm: 0, wide: 0, inks: ramp('54152e 852733 a83038 c53b39 df4940 ee5744 ff7150 ff9064 ffaf7c'), corner: [] as number[][] },
} as const;
const LINE = [[7, '#380b23'], [5, '#e82828'], [2, '#ffb975']] as const, ARROW = [[2, '#10192b'], [1, '#4975be'], [0, '#d3faff']] as const, HEAD: readonly Dot[] = [[-12, -2], [7, -2], [7, -8], [20, 0], [7, 8], [7, 2], [-12, 2]];
/** The digits of the numbered seals, dot for dot as in the approved picture of the second lesson. */
const DIGITS = ['...XX..|..XXX..|XXXXX..|..XXX..|..XXX..|..XXX..|..XXX..|..XXX..|..XXX..|XXXXXXX', '..XXXXX..|XXX..XXXX|XXX...XXX|XXX...XXX|.....XXX.|...XXX...|..XX.....|.XXXXXXXX|XXXXXXXXX|XXXXXXXXX', '..XXXX...|XXX..XXX.|XXX..XXX.|XXX..XXX.|.....XXX.|.....XX..|...XXX...|.....XXX.|......XXX|XXX...XXX|XXX...XXX|XXX..XXX.|..XXXXX..'].map(rows => rows.split('|'));
function number(put: (x: number, y: number, ink: readonly number[]) => void, n: number, x: number, y: number): void {
  const digit = DIGITS[n - 1]; if (!digit) return;
  for (let v = -9; v <= 9; v++) for (let u = -9; u <= 9; u++) { const far = u * u + v * v; if (far <= 86) put(x + u, y + v, rgb(far > 68 ? '#ffdeb0' : '#461c2b')); }
  digit.forEach((row, v) => [...row].forEach((on, u) => { if (on === 'X') put(x + u - (row.length >> 1), y + v - (digit.length >> 1), rgb('#ffea9b')); }));
}
const inside = (points: readonly Dot[], x: number, y: number) => { let on = false; points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) on = !on; }); return on; };

export function puzzleSigns({ width, height, data, stone }: Ground, { walks = [], check, lines, guards = [], watch = guards }: Signs, at: (square: number) => Square, miss?: { square: number; part: number }): void {
  const put = (x: number, y: number, ink: readonly number[]) => { if (x < 0 || y < 0 || x >= width || y >= height) return; const i = (y * width + x) * 4; for (let k = 0; k < 3; k++) data[i + k] = ink[k]; data[i + 3] = 255; };
  const corners = (square: number) => at(square).points.map(([x, y]): Dot => [Math.round(x), Math.round(y)]), way = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
  const light = (square: number, role: keyof typeof ROLES, much = 1) => {
    const points = corners(square), { part, arm, wide, inks, corner } = ROLES[role], near = points.map(([x, y], i): Dot => [x + way[i][0], y + way[i][1]]), xs = near.map(p => p[0]), ys = near.map(p => p[1]), l = Math.min(...xs), r = Math.max(...xs) + 1, t = Math.min(...ys), b = Math.max(...ys) + 1;
    const from = stone?.data ?? data, grey = (x: number, y: number) => { const i = (y * width + x) * 4; return .299 * from[i] + .587 * from[i + 1] + .114 * from[i + 2]; }; let sum = 0; for (let y = t; y < b; y++) for (let x = l; x < r; x++) sum += grey(x, y); const mean = sum / ((r - l) * (b - t));
    // The light comes from behind the feet. The relief of this very stone stays.
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (inside(near, x + .01, y + .01)) {
      const reach = 1 - ((x - (r + l - 1) / 2) / ((r - l) * .7)) ** 2 - ((y - t - (b - t) * .64) / ((b - t) * .75)) ** 2, ink = inks[Math.max(0, Math.min(8, Math.round(2.25 + 4.25 * reach + (grey(x, y) - mean) / 29)))], i = (y * width + x) * 4;
      put(x, y, ink.map((v, k) => Math.round(from[i + k] + (v - from[i + k]) * part * much / 255)));
    }
    if (!wide) return; const long = Math.round(arm * Math.min((points[1][0] - points[0][0]) / 68, 1.08)), in2 = (wide >> 1) + 2;
    points.forEach(([x, y], i) => { if (role === 'guard' && i < 2) return; const [sx, sy] = way[i], a = x + sx * in2, c = y + sy * in2;
      [wide, Math.max(2, wide - 3), Math.max(1, wide - 5)].forEach((w, n) => { const low = -(w >> 1), high = (w - 1) >> 1; for (let u = low; u <= long; u++) for (let v = low; v <= high; v++) { put(a + sx * u, c + sy * v, corner[n]); put(a + sx * v, c + sy * u, corner[n]); } }); });
  };
  // Each capture of a chain has its own arrow, and its number at the entry corner of the square.
  for (const { from, to } of walks.flatMap(walk => walk.by ? walk.by.map((stop, i, by) => ({ from: i ? by[i - 1] : walk.from, to: stop })) : [walk])) {
    if (from === to) continue; const [x, y] = at(from).foot.map(Math.round), [u, v] = at(to).foot.map(Math.round), turn = Math.atan2(v - y, u - x), c = Math.cos(turn), s = Math.sin(turn);
    const head = HEAD.map(([a, b]): Dot => [Math.round(c * a - s * b), Math.round(s * a + c * b)]), on = (dx: number, dy: number) => inside(head, dx + .01, dy + .01) || inside(head, dx - .01, dy - .01);
    for (const [more, ink] of ARROW) for (let dy = -24; dy <= 24; dy++) for (let dx = -24; dx <= 24; dx++) { let hit = false; for (let q = -more; q <= more && !hit; q++) for (let p = -more; p <= more && !hit; p++) hit = on(dx + p, dy + q); if (hit) put(x + dx, y - 21 + dy, rgb(ink)); }
  }
  if (miss?.part) light(miss.square, 'miss', miss.part);
  const count = () => { for (const { by } of walks) by?.forEach((square, i) => { const [x, y] = corners(square)[3]; number(put, i + 1, x + 12, y - 12); }); };
  if (check === undefined) { count(); return; }
  light(check, 'king'); for (const square of new Set(lines.map(line => line.from))) light(square, 'attacker'); for (const square of watch) light(square, 'guard');
  const middle = (square: number): Dot => { const points = corners(square); return [Math.round(points.reduce((n, p) => n + p[0], 0) / 4), Math.round(points.reduce((n, p) => n + p[1], 0) / 4) + 6]; };
  for (const { from, to, arc } of lines) {
    const a = middle(from), b = middle(to), dx = b[0] - a[0], dy = b[1] - a[1], up = dy > 0 || !dy && dx > 0 ? -1 : 1, c = arc ? [a[0] + dx / 2 + up * .25 * dy, a[1] + dy / 2 - up * .25 * dx] : [a[0] + dx / 2, a[1] + dy / 2];
    // It begins inside the body, so that no fleck of it lies between the feet.
    const way = Array.from({ length: 25 }, (_, i): Dot => { const k = .125 + .875 * i / 24; return [(1 - k) ** 2 * a[0] + 2 * k * (1 - k) * c[0] + k * k * b[0], (1 - k) ** 2 * a[1] + 2 * k * (1 - k) * c[1] + k * k * b[1]]; });
    const xs = way.map(p => p[0]), ys = way.map(p => p[1]);
    for (const [wide, ink] of LINE) for (let y = Math.floor(Math.min(...ys)) - 4; y <= Math.max(...ys) + 4; y++) for (let x = Math.floor(Math.min(...xs)) - 4; x <= Math.max(...xs) + 4; x++) if (way.some(([px, py], i) => {
      if (!i) return false; const [qx, qy] = way[i - 1], ex = px - qx, ey = py - qy, k = ((x - qx) * ex + (y - qy) * ey) / (ex * ex + ey * ey || 1); return k >= (i === 1 ? 0 : -.2) && k <= (i === 24 ? 1 : 1.2) && Math.abs((x - qx) * ey - (y - qy) * ex) <= wide / 2 * Math.hypot(ex, ey);
    })) put(x, y, rgb(ink));
  }
  count();
}
