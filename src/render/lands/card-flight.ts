import { clearLayer, gridOf, placeLayer } from './sword-grid';
import { isReady, widthOf, write } from '../../interface/play/page/letters';
import { CardSounds } from '../pixel/gesture-sound';
import { present, type Offer } from '../../interface/play/rival/card-play';
import { HIS } from './his-hand';
import { shrink } from './sword-phone';

/** HOW A CARD IS PLAYED, his cards and yours alike (26 December): it flies from the hand over the board and turns in the air, a light goes over it and shows its large picture, the picture stands for a moment above the piece, and then it draws together into what it does. It leaves the hand at the first step.
 * The way, the turns and the times are those of the approved film: 60 ticks in a second, tick 0 is the card in the hand, 36 the picture at rest, 53 its end, 68 the first moment of the effect, which the board plays. The board needs a fifth of a second before its effect shows (a king lifts his arms first), so it begins at 56.
 * Every dot of the turning card is one dot of the picture. sword.ts lends the place: this canvas lies before everything of the match and takes no press. */
type Pen = CanvasRenderingContext2D;
type Spot = readonly [x: number, y: number];
const REST = 36, FOLDS = 53, PLAYS = 56, LANDS = 68, STEP = 3, LENS = 620;
/** One row for every third tick: how far it has come, how far beside the straight way, the size of the picture, the band with its name, and its three turns. */
type Row = readonly [part: number, beside: number, w: number, h: number, band: number, yaw: number, pitch: number, roll: number];
export const YOURS: readonly Row[] = [[.004, 1, 148, 90, 24, .004, -.004, .001], [.046, 17, 148, 90, 23, .053, -.06, .014], [.133, 45, 148, 90, 16, .151, -.171, .04], [.249, 80, 148, 91, 8, .234, -.266, .061], [.387, 117, 148, 92, 0, .404, -.459, .106], [.534, 150, 148, 94, 0, .47, -.534, .123], [.678, 171, 148, 101, 0, .519, -.589, .136], [.821, 177, 152, 105, 0, .494, -.561, .129], [.934, 160, 178, 114, 0, .365, -.414, .095], [.996, 110, 196, 118, 0, .278, -.316, .073], [1.01, 58, 234, 126, 0, .114, -.129, .03], [1.002, 17, 249, 129, 0, .053, -.06, .014], [1, 0, 264, 132, 0, 0, 0, 0]];
export const THEIRS: readonly Row[] = [[0, 0, 120, 74, 16, -.002, .004, .001], [.032, 1, 120, 74, 16, -.032, .053, .012], [.096, 4, 120, 75, 10, -.09, .151, .035], [.178, 9, 120, 76, 6, -.14, .234, .055], [.283, 13, 125, 85, 0, -.241, .404, .095], [.397, 17, 134, 90, 0, -.28, .47, .11], [.521, 17, 159, 102, 0, -.309, .519, .122], [.639, 16, 174, 107, 0, -.295, .494, .116], [.753, 12, 206, 116, 0, -.217, .365, .086], [.849, 8, 221, 120, 0, -.166, .278, .065], [.932, 4, 246, 126, 0, -.068, .114, .027], [.982, 1, 255, 128, 0, -.032, .053, .012], [1, 0, 264, 132, 0, 0, 0, 0]];
/** The light of the picture as it draws together: its edge, and the deep colour behind it. */
const ICE = ['#f4feff', '#7fe3f4', '#1d7f9e'], FIRE = ['#fff6c8', '#ffb347', '#a8341a'], WIND = ['#fff4f0', '#f3b3b8', '#8a4560'], GREEN = ['#f2ffe4', '#9be39a', '#2c7a58'], GOLD = ['#fffbe0', '#ffd052', '#a85f1c'], VIOLET = ['#fbf0ff', '#c99bf2', '#5d378c'];
const LIGHT: Readonly<Record<string, readonly string[]>> = { icewall: ICE, freeze: ICE, salvation: ICE, firewall: FIRE, strike: FIRE, earthquake: FIRE, burn: FIRE, firestarter: FIRE, rally: FIRE, skylift: WIND, flight: WIND, vault: GREEN, control: VIOLET, curse: VIOLET, mimic: VIOLET };
/** The cards whose large picture is painted anew. */
export const LARGE = [...HIS] as const;

const pictures = new Map<string, HTMLImageElement>();
const load = (src: string): HTMLImageElement => { let image = pictures.get(src); if (!image) { image = new Image(); image.src = src; pictures.set(src, image); } return image; };
const own = (id: string) => (LARGE as readonly string[]).includes(id);
const small = (id: string) => own(id) ? `/ui/lands/hand/${id}.webp` : `/ui/pixel-art/card-${id || 'back'}.webp`, large = (id: string) => own(id) ? `/ui/lands/cards/${id}.webp` : small(id);
/** Asks for the pictures of both hands early, so that no card flies without one. */
export const cardSounds = new CardSounds();
export function readyFlight(ids: Iterable<string>): void {
  cardSounds.warm();
  for (const id of ids) { load(small(id)); load(large(id)); }
}

interface Sheet { w: number; h: number; dots: Uint32Array }
const sheet = (w: number, h: number): [HTMLCanvasElement, Pen] => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return [canvas, canvas.getContext('2d', { willReadFrequently: true })!]; };
/** A picture that fills w x h dots: its middle, drawn again with fewer dots. A smaller one shows each of its dots two by two, with a dark edge where it ends. */
function filled(name: string, image: HTMLImageElement | undefined, w: number, h: number): Sheet | undefined {
  if (!image?.complete || !image.naturalWidth) return undefined; const { naturalWidth: W, naturalHeight: H } = image, wide = Math.min(W, Math.round(H * w / h)), tall = Math.min(H, Math.round(W * h / w)), [part, pen] = sheet(wide, tall); pen.drawImage(image, -((W - wide) >> 1), -((H - tall) >> 1));
  const [, g] = sheet(w, h); g.imageSmoothingEnabled = false; if (W * 1.5 < w) { g.fillStyle = '#0f0c1e'; g.fillRect(0, 0, w, h); g.drawImage(image, (w >> 1) - W, (h >> 1) - H, 2 * W, 2 * H); } else if (wide > w) g.drawImage(shrink(`flight/${name}`, part, w, h), 0, 0); else g.drawImage(part, 0, 0, w, h); return { w, h, dots: new Uint32Array(g.getImageData(0, 0, w, h).data.buffer) };
}
/** The band with the name below the picture, as on the card that you touched. */
function label(name: string, w: number): Sheet {
  const h = 24, [canvas, g] = sheet(w, h); g.fillStyle = '#0f0c1e'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffcf62'; g.fillRect(0, 0, w, 1); if (isReady()) { const size = widthOf(name, 18, 'strong') <= w - 8 ? 18 : 14; write(g, name, { face: 'strong', size, tone: 'gold', edge: false, x: w >> 1, y: 11 }); }
  return { w: canvas.width, h, dots: new Uint32Array(g.getImageData(0, 0, w, h).data.buffer) };
}
const ink = (hex: string, alpha = 255) => (alpha << 24 | parseInt(hex.slice(5, 7), 16) << 16 | parseInt(hex.slice(3, 5), 16) << 8 | parseInt(hex.slice(1, 3), 16)) >>> 0;
const mix = (dot: number, white: number) => { let out = 0xff000000; for (const at of [0, 8, 16]) { const v = dot >>> at & 255; out |= Math.round(v + (255 - v) * white) << at; } return out >>> 0; };
const dull = (dot: number, part: number) => { let out = 0xff000000; for (const at of [0, 8, 16]) out |= Math.round((dot >>> at & 255) * part) << at; return out >>> 0; };
const DARK = ink('#100b19'), RIM = ink('#ffc940'), EDGE = ink('#fff1b0'), INNER = ink('#0f0c1e');

/** Where the picture stands: above the head of the piece, or below its feet when there is no room; always inside the board. */
export function openAt([x, y]: Spot, phone: boolean): { at: Spot; w: number; h: number } {
  const [w, h] = phone ? [232, 116] : [264, 132], [left, right, top] = phone ? [24, 561, 316] : [58, 660, 176], up = y - 78 - (h >> 1), half = w >> 1; // 78: a figure and a little air
  return { at: [Math.round(Math.max(left + half, Math.min(right - half, x))), Math.round(up - half / 2 < top ? y + 14 + (h >> 1) : up)], w, h };
}
export interface Pose { x: number; y: number; w: number; h: number; band: number; yaw: number; pitch: number; roll: number }
/** The card at one tick of its way. It bows to the nearer edge, so that it never crosses its own hand. */
export function poseAt(tick: number, from: Spot, open: { at: Spot; w: number; h: number }, his: boolean): Pose {
  const rows = his ? THEIRS : YOURS, t = Math.max(0, Math.min(REST, tick)) / STEP, i = Math.min(rows.length - 2, Math.floor(t)), row = rows[i].map((v, k) => v + (rows[i + 1][k] - v) * (t - i)) as unknown as Row;
  const [part, beside, w, h, band, yaw, pitch, roll] = row, [x0, y0] = from, [x1, y1] = open.at, side = x0 > x1 || x0 === x1 && x0 > 293 ? 1 : -1, near = Math.min(1, Math.abs(y1 - y0) / 517), scale = 1 + (open.w / 264 - 1) * Math.max(0, (w - 148) / 116), turn = his ? -side : side;
  return { x: x0 + (x1 - x0) * part + side * beside * near, y: y0 + (y1 - y0) * part, w: w * scale, h: 90 > h ? h : 90 + (h - 90) * (open.h - 90) / 42, band, yaw: yaw * turn, pitch, roll: roll * turn };
}
/** Draws the card in the air. `reveal`: the light goes over it (`lit`); left of the light lies the large picture. */
export function drawCard(g: Pen, pose: Pose, front: Sheet, back: Sheet, name: Sheet, reveal: number, room: { w: number; h: number }): void {
  const { x, y, yaw, pitch, roll } = pose, W = Math.round(pose.w), H = Math.round(pose.h), B = Math.round(pose.band), hw = W / 2 + 3, hh = (H + B) / 2 + 3, flat = !yaw && !pitch && !roll;
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  // The card plane (u, v) in space: turned about its upright, then its level middle line, then in the plane of the screen.
  const ax = cr * cy - sr * sp * sy, ay = sr * cy + cr * sp * sy, az = -cp * sy, bx = -sr * cp, by = cr * cp, bz = sp;
  const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => { const z = LENS / (LENS + az * u + bz * v); return [(ax * u + bx * v) * z, (ay * u + by * v) * z]; });
  const left = Math.max(0, Math.floor(x + Math.min(...corners.map(c => c[0])) - 1)), top = Math.max(0, Math.floor(y + Math.min(...corners.map(c => c[1])) - 1)), right = Math.min(room.w, Math.ceil(x + Math.max(...corners.map(c => c[0])) + 1)), foot = Math.min(room.h, Math.ceil(y + Math.max(...corners.map(c => c[1])) + 1)), wide = right - left, tall = foot - top; if (wide < 1 || tall < 1) return;
  const image = g.createImageData(wide, tall), out = new Uint32Array(image.data.buffer), shade = 1 - .3 * Math.min(1, Math.abs(yaw) * .7 + Math.abs(pitch) * .5), cx = flat ? Math.round(x) + (W & 1 ? .5 : 0) : x, cyy = flat ? Math.round(y) + (H + B & 1 ? .5 : 0) : y;
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
    const X = left + i + .5 - cx, Y = top + j + .5 - cyy, a = LENS * ax - X * az, b = LENS * bx - X * bz, c = LENS * ay - Y * az, d = LENS * by - Y * bz, det = a * d - b * c; if (det <= 0) continue;
    const u = LENS * (X * d - b * Y) / det, v = LENS * (a * Y - c * X) / det, du = hw - Math.abs(u), dv = hh - Math.abs(v); if (du < 0 || dv < 0 || du + dv < 6) continue;
    const near = Math.min(du, dv, (du + dv - 6) * .707); let dot: number;
    if (near < 1) dot = DARK; else if (near < 2) dot = v < -hh + 2 ? EDGE : RIM; else if (near < 3) dot = INNER; else {
      const p = u + W / 2, q = v + hh - 3;
      if (q >= H) dot = name.dots[Math.min(name.h - 1, Math.floor(q - H)) * name.w + Math.min(name.w - 1, Math.floor(p * name.w / W))];
      else { const s = p / W - (q / H - .5) * .16, face = s < reveal ? back : front, away = Math.abs(s - reveal); dot = face.dots[Math.min(face.h - 1, Math.floor(q * face.h / H)) * face.w + Math.min(face.w - 1, Math.floor(p * face.w / W))]; if (shade < 1) dot = dull(dot, shade); if (reveal > -.09 && reveal < 1.09) dot = away < .035 ? mix(dot, .85) : away < .08 ? mix(dot, .5) : away < .15 ? mix(dot, .2) : dot; }
    }
    out[j * wide + i] = dot;
  }
  // Its shade falls on the board, deeper while it is high.
  const lift = 5 + Math.round(9 * Math.min(1, (Math.abs(yaw) + Math.abs(pitch)) / 1.1)), [canvas, pen] = sheet(wide, tall); pen.putImageData(image, 0, 0); const [dark, own] = sheet(wide, tall); own.drawImage(canvas, 0, 0); own.globalCompositeOperation = 'source-in'; own.fillStyle = 'rgba(14, 8, 26, .42)'; own.fillRect(0, 0, wide, tall);
  g.drawImage(dark, left + (lift >> 1), top + lift); g.drawImage(canvas, left, top);
}
/** A steady ragged edge: how much sooner or later the light reaches this side of the picture. */
const ragged = (angle: number) => .1 * Math.sin(angle * 5 + 1.3) + .07 * Math.sin(angle * 11 + .4) + .05 * Math.sin(angle * 23 + 2.1);
/** The picture draws together: light eats its edge, and what is left runs into the square. `part` goes from 0 to 1. */
export function drawFold(g: Pen, part: number, { at: [x, y], w, h }: { at: Spot; w: number; h: number }, [tx, ty]: Spot, picture: Sheet, light: readonly string[]): void {
  const first = Math.min(1, part / .45), then = Math.max(0, (part - .45) / .55), pull = then * then, size = 1 - .82 * pull, reach = (1.5 - .75 * first) * (1 - .35 * then), cx = x + (tx - x) * pull, cy = y + (ty - 26 - y) * pull, W = Math.ceil(w * size / 2), H = Math.ceil(h * size / 2), long = 1 + .9 * then * (1 - then) * 2, [bright, body, deep] = light.map(hex => ink(hex));
  const wide = 2 * W + 8, tall = Math.ceil(2 * H * long) + 8, image = g.createImageData(wide, tall), out = new Uint32Array(image.data.buffer);
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
    const u = (i + .5 - wide / 2) / W, v = (j + .5 - tall / 2) / (H * long), far = Math.hypot(u, v) - ragged(Math.atan2(v, u)) * (.6 + first), box = Math.max(Math.abs(u), Math.abs(v)); if (far > reach || box > 1) continue;
    const near = Math.min((reach - far) * H, (1 - box) * H + (first < .3 ? 0 : 9)), p = Math.min(picture.w - 1, Math.max(0, Math.floor((u + 1) / 2 * picture.w))), q = Math.min(picture.h - 1, Math.max(0, Math.floor((v + 1) / 2 * picture.h))), dot = picture.dots[q * picture.w + p];
    out[j * wide + i] = near < 1.2 ? deep : near < 2.6 ? body : near < 4 ? bright : then > .25 ? mix(dot, Math.min(.75, (then - .25) * 1.1)) : dot;
  }
  const [canvas, pen] = sheet(wide, tall); pen.putImageData(image, 0, 0); g.drawImage(canvas, Math.round(cx - wide / 2), Math.round(cy - tall / 2));
}

/** How far the light has gone over the card. It leans, so it begins a little before the card and ends a little behind it. */
export const lit = (tick: number): number => -.1 + 1.2 * Math.max(0, Math.min(1, (tick - 6) / 13));

export interface Played { id: string; name: string; /** The middle of the card in its hand, and the feet of the piece on its square: on the screen. */ from: Spot; feet: Spot; his: boolean }
/** The flight of one card. The board waits with the effect until it lands; a tap ends it at once, as every film of the match. Nothing, when the sword does not stand with a hand or motion is off. */
export function cardFlight(game: HTMLElement, { id, name, from, feet, his }: Played): Offer | undefined {
  const sword = game.querySelector<HTMLCanvasElement>(':scope > canvas.kd-sword:not(.kd-clocks)'); if (game.dataset.sword !== 'hand' || !sword || document.documentElement.dataset.motion === 'reduce' || document.hidden) return undefined;
  readyFlight([id]);
  const image = load(small(id));
  if (!image.complete || !image.naturalWidth) return;
  const grid = gridOf(sword); if (!grid) return;
  const phone = game.dataset.fit === 'phone' || !game.dataset.fit && grid.dot !== 1;
  const bounds = phone ? { w: 585, h: 1266 } : { w: 718, h: 937 };
  const box = sword.getBoundingClientRect(), dot = grid.dot, local = ([x, y]: Spot): Spot => [(x - box.left) / dot, (y - box.top) / dot], start = local(from), foot = local(feet), open = openAt(foot, phone);
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, w = his ? 120 : 148; canvas.className = 'kd-sword kd-card-flight'; canvas.dataset.flying = ''; canvas.ariaHidden = 'true'; placeLayer(canvas, grid, 0, 0, bounds.w, bounds.h); canvas.style.zIndex = '6';
  const front = filled(`${id}/front`, image, w, his ? 74 : 90), band = label(name, w); let back: Sheet | undefined, begun = performance.now(), frame = 0;
  // Leave the ordinary card cue in charge until the front can actually be drawn.
  if (!front) return;
  const flight = cardSounds.flight(his);
  const step = (now: number): void => {
    const tick = Math.floor((now - begun) * .06); back ??= filled(`${id}/back`, load(large(id)), open.w, open.h); const picture = back ?? front; clearLayer(g); if (!picture || !front || tick >= LANDS + 2) return;
    // The row can close as soon as the picture comes to rest. Skipping removes the canvas.
    if (tick >= REST) delete canvas.dataset.flying;
    if (tick < FOLDS) drawCard(g, poseAt(tick, start, open, his), front, picture, band, back ? lit(tick) : -.1, bounds);
    else {
      flight.fold();
      drawFold(g, Math.min(1, (tick - FOLDS + 1) / (LANDS + 2 - FOLDS)), open, foot, picture, LIGHT[id] ?? GOLD);
    }
    frame = requestAnimationFrame(step);
  };
  const dismiss = () => { cancelAnimationFrame(frame); canvas.remove(); };
  sword.after(canvas); begun = performance.now(); step(begun);
  // The picture still draws together while the board begins.
  return present(PLAYS * 1000 / 60, () => false, dismiss, () => {}, () => { setTimeout(dismiss, (LANDS + 4 - PLAYS) * 1000 / 60); }, flight.cancel);
}
