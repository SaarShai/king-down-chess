/**
 * The two kings live through the match. A captured piece flies to the king who captured, as a gold coin with its head on it,
 * and his crown jumps; the other king winces. A king in check starts up. The king whose turn it is stands taller.
 * It only shows what the board has told already (drama.ts) and holds nothing back: any touch ends it at its last state.
 */
import { onDrama, type DramaEvents } from '../play/drama';
import { pieceArt } from '../play/piece-art';
import { glint } from './crown';
import { living } from '../../render/pixel/cast/switch';
import { fast, held, onTouch, pixel, poses, second, settle, still, unit, whole, type Pose } from './play';
import { STEP } from './times';
import './kings.css';

/** One drawn pose, in art pixels: `x`, `y` move the king, `cx`, `cy` move his crown from its place on his head. */
export interface Act { x?: number; y?: number; cx?: number; cy?: number }
interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/** The coin hops off its square and flies to the king: from `dx`, `dy` art pixels away to 0, 0. Each place stands one STEP. `bow`: so high its way goes up in the middle.
 * `late`: it goes up or down before it goes to the side, and below 1 the other way round. `aside`: so far to the right in the middle of its way. */
export function facePath(dx: number, dy: number, FLY = 7, { HOP = [4, 6], bow = 10, late = 1.25, aside = 0 }: { HOP?: readonly number[]; bow?: number; late?: number; aside?: number } = {}): Pose[] {
  const top = dy - HOP.at(-1)!;
  return [...HOP.map(up => ({ x: dx, y: dy - up })), ...Array.from({ length: FLY }, (_, i) => {
    const k = (i + 1) / FLY, left = 1 - k ** 1.25;
    return i === FLY - 1 ? { x: 0, y: 0 } : { x: Math.round(dx * (1 - k ** late) + aside * Math.sin(Math.PI * k)), y: Math.round(top * left - bow * Math.sin(Math.PI * k)) };
  })];
}
/** A part of the table, in art pixels from the king to whom the coin flies. */
export interface Part { left: number; right: number; top: number; bottom: number }
/** How many places of a way lie over this part. */
export const over = (way: readonly Pose[], { left, right, top, bottom }: Part): number => way.filter(({ x = 0, y = 0 }) => x + COIN / 2 > left && x - COIN / 2 < right && y + COIN / 2 > top && y - COIN / 2 < bottom).length;
/** The coin never flies over the face of the winner, and over as few of the other faces as it can: the way of every coin when that one is free, else the first best way round. */
export function wayRound(dx: number, dy: number, face: Part, FLY?: number, others: readonly Part[] = []): Pose[] {
  const cost = (way: readonly Pose[]) => over(way, face) * 100 + others.reduce((sum, other) => sum + over(way, other), 0);
  let best = facePath(dx, dy, FLY), least = cost(best);
  for (const aside of [0, 14, -14, 26, -26, 38]) for (const HOP of [[4, 6], [1, 2]]) for (const late of [1.25, 1.8, 2.5, .8, .5]) for (const bow of [10, 0, -10, 20, -20, 32, 44, 56]) {
    if (!least) return best;
    const way = facePath(dx, dy, FLY, { HOP, bow, late, aside }), meets = cost(way); if (meets < least) { best = way; least = meets; }
  }
  return best;
}
/** He stands where the medal leaves (the edge of the board, or a phone: there it is nearly as wide as his square): it leaves below his face. */
export const below = (from: Point, face: Part, u: number): Point => from.x + (COIN / 2 + 1) * u > face.left && from.x - (COIN / 2 + 1) * u < face.right ? { ...from, y: Math.max(from.y, face.bottom + (COIN / 2 + 3) * u) } : from;
/** Two living figures meet: the coin waits until the captured one goes down, so that his face is seen. */
export const FALLS = 460;
/** Where the coin leaves its square: over the head, or where the living figure lies. */
const HEAD = living ? .62 : .3;
/** A film says where the captured one lies: the coin leaves low on the floor, under the face of somebody who stands there. */
const FLOOR = .78;
/** The face of the winner on his square: half of its width, its top and its bottom (shares of the square). */
const FACE = { half: .36, top: -.2, bottom: .5 };
/** The face of somebody who stands on another square. */
const OTHER = { half: .13, top: -.1, bottom: .36 };
const faceAt = (x: number, top: number, width: number, height: number, face: typeof FACE): Part => ({ left: x - face.half * width, right: x + face.half * width, top: top + face.top * height, bottom: top + face.bottom * height });
/** Behind the king it falls out of sight. */
export const DROP: readonly Pose[] = [{ y: 4 }, { y: 11 }];
/** He has it: the crown jumps off his head and lands. `room` is what the crown has above it. */
export function answerActs(room: number): Act[] {
  const up = Math.max(1, Math.min(5, room)), dip = up < 4 ? 2 : 1;
  return [{ y: dip, cy: -up - dip }, { y: dip - 1, cx: 1, cy: 1 - up - dip }, { y: 1 }];
}
/** The blow hurts: down and away from it (1 right, -1 left), and the crown slips after him. */
export const winceActs = (away: number): Act[] =>
  [{ x: 2 * away, y: 2, cx: -2 * away, cy: -2 }, { x: 2 * away, y: 3, cx: 2 * away, cy: 1 }, { x: away, y: 1, cx: 2 * away, cy: 1 }, { cx: away }];
/** Check: his head comes up at once, the crown a pose later. */
export function alarmActs(room: number): Act[] {
  const up = Math.max(2, Math.min(5, room));
  return [{ y: 2 - up, cy: 2 }, { y: -up }, { y: -up, cy: -1 }, { y: -2 }];
}
/** The king who gives check leans over the board: 1 down for the rival, -1 up for you. */
export const leanActs = (way: number): Act[] => [1, 2, 2, 1].map(far => ({ y: far * way }));

/** The crown alone: what the picture with the crown has and the picture without it has not. */
export function crownOf(full: Pixels, bare: Pixels): Uint8ClampedArray {
  const out = new Uint8ClampedArray(full.data.length);
  for (let i = 0; i < out.length; i += 4) {
    if (full.data[i + 3] && [0, 1, 2, 3].some(c => full.data[i + c] !== bare.data[i + c])) for (let c = 0; c < 4; c++) out[i + c] = full.data[i + c];
  }
  return out;
}

/** The coin: 18 art pixels wide, drawn on the half pixels of the portraits. */
const COIN = 18, FINE = COIN * 2;
const ink = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
export function coinOf(figure: Pixels, dark: boolean): Uint8ClampedArray {
  const { width, height, data } = figure, out = new Uint8ClampedArray(FINE * FINE * 4), solid = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && data[(y * width + x) * 4 + 3] > 127;
  const ring = (x: number, y: number) => Math.hypot((x >> 1) - (COIN - 1) / 2, (y >> 1) - (COIN - 1) / 2);
  const put = (x: number, y: number, [r, g, b]: number[]) => out.set([r, g, b, 255], (y * FINE + x) * 4);
  for (let y = 0; y < FINE; y++) for (let x = 0; x < FINE; x++) {
    const far = ring(x, y); if (far > 8.9) continue;
    put(x, y, ink(far > 7.9 ? '#33170e' : far > 6.4 ? y < 12 ? '#ffe48a' : y < 25 ? '#eea930' : '#a8601c' : dark ? '#f1d6b0' : '#24435c'));
  }
  // The head: the first rows of the figure round their own middle. It looks out over the upper rim and ends inside the lower one.
  let top = 0; while (top < height && !Array.from({ length: width }, (_, x) => x).some(x => solid(x, top))) top++;
  let sum = 0, n = 0; for (let y = top + 4; y < top + 24; y++) for (let x = 0; x < width; x++) if (solid(x, y)) { sum += x; n++; }
  const middle = n ? Math.round(sum / n) : width >> 1;
  for (let y = 0; y < FINE - 4; y++) for (let x = 5; x < FINE - 5; x++) {
    const from = middle - (FINE >> 1) + x, row = top + y - 1;
    if (solid(from, row) && (y < FINE / 2 ? ring(x, y) <= 8.9 || y < 12 : ring(x, y) <= 6.4)) put(x, y, [...data.slice((row * width + from) * 4, (row * width + from) * 4 + 3)]);
  }
  return out;
}

// The pictures. They are made once, before they are needed; without them the king moves as one piece and no coin flies.
const load = async (src: string) => { const image = new Image(); image.src = src; await image.decode(); return image; };
const sheet = (width: number, height: number) => {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: false })!; pen.imageSmoothingEnabled = false; return { canvas, pen };
};
const read = (image: HTMLImageElement, cell: number) => {
  // In the memory of the page: to read from the graphics chip waits for all that is being drawn, and the coin is made while a piece falls.
  const canvas = document.createElement('canvas'); canvas.width = Math.ceil(image.naturalWidth / cell); canvas.height = Math.ceil(image.naturalHeight / cell);
  const pen = canvas.getContext('2d', { willReadFrequently: true })!; pen.imageSmoothingEnabled = false; pen.drawImage(image, 0, 0, canvas.width, canvas.height); return pen.getImageData(0, 0, canvas.width, canvas.height);
};
const drawn = (pixels: Uint8ClampedArray, width: number, height: number) => {
  const { canvas, pen } = sheet(width, height), data = pen.createImageData(width, height); data.data.set(pixels); pen.putImageData(data, 0, 0); return canvas;
};
interface Art { full: HTMLImageElement; bare: HTMLImageElement; crown: HTMLCanvasElement }
const arts = new Map<string, Art | undefined>(), coins = new Map<string, HTMLCanvasElement | undefined>();
function prepareKing(bust: HTMLImageElement): Art | undefined {
  const src = bust.getAttribute('src') ?? '';
  if (!/\/pixel-art\/king-[a-z]+-[wb]\.webp$/.test(src) || arts.has(src)) return arts.get(src);
  arts.set(src, undefined);
  void Promise.all([load(src), load(src.replace(/\.webp$/, '-bare.webp'))]).then(([full, bare]) => {
    const a = read(full, 1); arts.set(src, { full, bare, crown: drawn(crownOf(a, read(bare, 1)), a.width, a.height) });
  }).catch(() => { arts.delete(src); });
  return undefined;
}
type Stood = DramaEvents['contact']['captured'];
const coinKey = ({ piece, side }: Stood) => `${piece}-${side ? 'b' : 'w'}`;
function prepareCoin(piece: Stood): void {
  const key = coinKey(piece);
  // A King falls with the match, and no coin of him flies: his figures carry the name of his house, so there is no `king-b`.
  if (piece.piece === 'king' || !pixel() || still() || coins.has(key)) return;
  coins.set(key, undefined);
  // The figures are saved eight times larger than they are drawn.
  void load(pieceArt(key)).then(image => { coins.set(key, drawn(coinOf(read(image, 8), !!piece.side), FINE, FINE)); }).catch(() => { coins.delete(key); });
}

interface King { bust: HTMLImageElement; busy?: 'answer' | 'wince' | 'alarm'; /** Coins on their way to him. */ due: number; after?: () => void }
const kings = new WeakMap<Element, King>();
let table: HTMLElement | undefined;
const kingOf = (own: boolean): King | undefined => {
  const bust = table?.querySelector<HTMLImageElement>(own ? '.play-own > .own-bust' : '.rival-seat .rival-bust');
  if (!bust?.offsetWidth) return;
  let king = kings.get(bust); if (!king) kings.set(bust, king = { bust, due: 0 });
  return king;
};

// Everything that runs ends together: a touch, a match that ends, a screen that goes.
const nodes = new Set<HTMLElement>(), acting = new Set<King>();
let round = 0, running = 0, forget: (() => void) | undefined;
/** Count one motion in. The answer counts it out, and says whether it may go on (nothing has ended it). */
function begin(): () => boolean {
  const mine = round; let out = false;
  if (!running++) forget = onTouch(stop);
  return () => { const goes = mine === round; if (goes && !out && !--running) forget?.(); out = true; return goes; };
}
function stop(): void {
  round++; running = 0; forget?.(); forget = undefined;
  for (const node of [...nodes]) { settle(node); node.remove(); } nodes.clear();
  for (const king of [...acting]) { king.due = 0; king.after = undefined; settle(king.bust); king.busy = undefined; } acting.clear();
}
const part = (css: string) => { const node = document.createElement('i'); node.className = css; node.setAttribute('aria-hidden', 'true'); return node; };

/** Room round a portrait in its frame of poses, in cells of the picture. */
const SIDE = 8, OVER = 20;
/** Show one king in these poses. The picture itself waits, unseen, at its place. */
function act(king: King, kind: NonNullable<King['busy']>, acts: readonly Act[]): void {
  const { bust, after } = king, art = prepareKing(bust), goes = begin();
  // What waits for him waits for this one too.
  king.after = undefined; settle(bust); king.after = after; king.busy = kind; acting.add(king);
  let stage: HTMLElement | undefined;
  const done = () => {
    if (stage) { settle(stage.firstElementChild!); stage.remove(); nodes.delete(stage); }
    if (!goes()) return;
    king.busy = undefined; if (!king.due) { const next = king.after; king.after = undefined; next?.(); }
  };
  if (!art) { poses(bust, acts.map(({ x, y }) => ({ x, y })), { channel: 'act', done }); return; }
  const cells = art.full.naturalWidth, rows = art.full.naturalHeight, scale = bust.offsetWidth / cells, wide = cells + 2 * SIDE, high = rows + OVER, by = Math.max(1, Math.round(unit() / scale));
  const { canvas, pen } = sheet(wide * acts.length, high);
  acts.forEach(({ x = 0, y = 0, cx = 0, cy = 0 }, i) => {
    const left = SIDE + x * by, top = OVER + y * by;
    pen.save(); pen.beginPath(); pen.rect(i * wide, 0, wide, high); pen.clip(); pen.translate(i * wide, 0);
    const body = cx || cy ? art.bare : art.full;
    pen.drawImage(body, left, top);
    // A king who comes up has more of his shoulders to show: the last row goes on down to the edge.
    if (y < 0) pen.drawImage(body, 0, rows - 1, cells, 1, left, top + rows, cells, -y * by);
    if (cx || cy) pen.drawImage(art.crown, left + cx * by, top + cy * by);
    pen.restore();
  });
  stage = part('motion-king');
  Object.assign(stage.style, { left: `${bust.offsetLeft - SIDE * scale}px`, top: `${bust.offsetTop - OVER * scale}px`, width: `${wide * scale}px`, height: `${high * scale}px` });
  Object.assign(canvas.style, { width: `${wide * acts.length * scale}px`, height: `${high * scale}px` });
  stage.append(canvas); nodes.add(stage); bust.after(stage);
  held(canvas, acts.map((_, i) => ({ transform: `translateX(${-i * wide * scale}px)` })));
  held(bust, acts.map(() => ({ visibility: 'hidden' })), { channel: 'act', done });
}
/** What the crown has above it. Its points may leave the picture a little. */
const roomOver = ({ bust }: King) => Math.floor(Math.max(0, bust.getBoundingClientRect().top) / unit()) + 3;

interface Point { x: number; y: number }
/** The middle of a part, or the place at `deep` of its height. */
const spot = (part: Element, deep = .5): Point => { const { left, top, width, height } = part.getBoundingClientRect(); return { x: left + width / 2, y: top + height * deep }; };
interface Flight { back?: boolean; wide?: number; high?: number; beats?: number; /** It stands so long before it flies. */ lead?: number; /** It goes out on its square and does not fall behind a king. */ ends?: boolean; /** So many ms nothing of it is seen. */ wait?: number; /** the face of the winner, on the page */ face?: Part; /** the faces of all others */ others?: readonly Part[] }
/** Something small flies over the board: the coin of a captured piece to the king and down behind him, a medal to its square, a crown. */
function fly(from: Point, to: Point, face: HTMLElement, arrive: (arrived: boolean) => void, { back = false, wide = COIN, high = wide, beats, lead = 0, ends = back, wait = 0, face: winner, others = [] }: Flight = {}): void {
  const box = table!.getBoundingClientRect(), u = unit(), goes = begin();
  const x = whole(to.x - box.left), y = whole(to.y - box.top);
  const dx = Math.round((from.x - box.left - x) / u), dy = Math.round((from.y - box.top - y) / u);
  const art = ({ left, right, top, bottom }: Part): Part => ({ left: (left - box.left - x) / u, right: (right - box.left - x) / u, top: (top - box.top - y) / u, bottom: (bottom - box.top - y) / u });
  const way = winner ? wayRound(dx, dy, art(winner), beats, others.map(art)) : facePath(dx, dy, beats);
  // Undo: the short way back, and it is over when it stands on its square.
  const path = back ? way.slice(1).reverse().filter((_, i) => i % 2 === 1) : [...Array.from({ length: lead }, () => ({ ...way[0], y: way[0].y! + 4 })), ...way];
  const node = part('motion-spoil'), sparks = [part('motion-spark'), part('motion-spark')];
  node.append(face);
  const later = wait ? { delay: wait, rest: true } : {}, shown = (list: readonly Pose[]) => list.map(pose => ({ ...pose, seen: true }));
  const put = (thing: HTMLElement, w: number, h = w) => Object.assign(thing.style, { left: `${x - w / 2 * u}px`, top: `${y - h / 2 * u}px`, width: `${w * u}px`, height: `${h * u}px`, visibility: wait ? 'hidden' : '' });
  put(node, wide, high);
  for (const spark of sparks) put(spark, 2);
  for (const thing of [...sparks, node]) { nodes.add(thing); table!.append(thing); }
  const gone = (thing: HTMLElement) => { thing.remove(); nodes.delete(thing); };
  sparks.forEach((spark, i) => poses(spark, shown(path.map((_, at) => { const { x = 0, y = 0 } = path[Math.max(0, at - 1 - i)]; return { x: x + (i ? -3 : 2), y: y + 2 + i }; })), { beat: STEP, ...later, done: () => gone(spark) }));
  poses(node, shown(path), { beat: STEP, ...later, done: (arrived = true) => {
    if (!goes()) { gone(node); return; }
    if (!ends) { const falls = begin(); poses(node, shown(DROP.map(({ y = 0 }) => ({ y: Math.round(y * high / COIN) }))), { beat: STEP, done: () => { falls(); gone(node); } }); }
    else gone(node);
    arrive(arrived);
  } });
}
const coinFace = (coin: HTMLCanvasElement): HTMLElement => { const { canvas, pen } = sheet(FINE, FINE); pen.drawImage(coin, 0, 0); canvas.style.width = canvas.style.height = '100%'; return canvas; };

/** Where the coin leaves: the middle of the one who lies there, and never outside of the board. */
export const lies = (x: number, wide: number, medal: number, left: number, right: number): number => Math.max(left + wide / 2, Math.min(right - wide / 2, x + medal * wide));
function struck({ by, yours, captured, medal }: DramaEvents['contact']): void {
  if (!table?.isConnected || !pixel() || still() || captured.side === by || table.dataset.finale) return;
  const winner = kingOf(yours), loser = kingOf(!yours), square = table.querySelector(`.play-square[data-square="${captured.square}"]`);
  if (loser && loser.busy !== 'wince') {
    const at = square?.getBoundingClientRect(), him = loser.bust.getBoundingClientRect();
    act(loser, 'wince', winceActs(at && at.left + at.width / 2 > him.left + him.width / 2 ? -1 : 1));
  }
  const goal = winner?.bust ?? table.querySelector<HTMLElement>(yours ? '.match-scroll' : '.foe-scroll'), coin = coins.get(coinKey(captured));
  if (!goal?.offsetWidth || !square || !coin) { prepareCoin(captured); if (winner) act(winner, 'answer', answerActs(roomOver(winner))); return; }
  if (winner) { winner.due++; acting.add(winner); }
  const from = spot(square, medal?.by === undefined ? HEAD : FLOOR), box = table.getBoundingClientRect(), { width, height, top } = square.getBoundingClientRect(), him = from.x + (medal?.by ?? 0) * width;
  const face = medal?.by === undefined ? undefined : faceAt(him, top, width, height, FACE);
  if (face) { const steps = -medal!.by! * width / 2; if (steps > 0) face.right += steps; else face.left += steps; } // he is on his way to the middle while it flies
  const others = face && medal?.stand?.flatMap(sq => { const at = table!.querySelector(`.play-square[data-square="${sq}"]`)?.getBoundingClientRect(); return at ? [faceAt(at.left + at.width / 2, at.top, at.width, at.height, OTHER)] : []; });
  if (medal) from.x = lies(from.x, width, medal.x, box.left, box.right);
  fly(face ? below(from, face, unit()) : from, spot(goal), coinFace(coin), () => { if (!winner) return; winner.due = Math.max(0, winner.due - 1); if (winner.bust.isConnected) act(winner, 'answer', answerActs(roomOver(winner))); }, living ? { wait: medal?.wait ?? FALLS * (fast() ? .5 : 1), face, others } : {});
}

/** Undo draws the check of an earlier moment again: that is no new alarm. */
let quiet = false;
/** Undo: the captured piece leaves the king again. */
function returned({ yours, captured }: DramaEvents['undo']): void {
  const goal = kingOf(yours)?.bust;
  quiet = true; setTimeout(() => { quiet = false; });
  stop();
  if (!table?.isConnected || !pixel() || still() || !goal) return;
  for (const piece of captured) {
    const square = table.querySelector(`.play-square[data-square="${piece.square}"]`), coin = coins.get(coinKey(piece));
    if (square && coin) fly(spot(square, HEAD), spot(goal), coinFace(coin), () => {}, { back: true });
  }
}

/** A king uses his power: he starts up, and its medal flies from its place to the square where it acts. The place is dark already. */
function cast({ yours, to, targets }: DramaEvents['powerCast']): void {
  if (!table?.isConnected || !pixel() || still() || second() || table.dataset.finale) return;
  const king = kingOf(yours), medal = table.querySelector<HTMLImageElement>(`${yours ? '.play-own' : '.play-opp'} .play-power .play-power-coin img`), square = table.querySelector(`.play-square[data-square="${targets[0] ?? to}"]`);
  if (king && !king.busy) act(king, 'answer', answerActs(roomOver(king)));
  if (!medal?.offsetWidth || !square) return;
  const face = medal.cloneNode() as HTMLElement, place = spot(square);
  fly(spot(medal), place, face, arrived => { if (arrived) glint(place.x, place.y); }, { wide: Math.round(medal.getBoundingClientRect().width / unit()), beats: 8, ends: true });
  poses(medal.parentElement!, [{ y: 2 }, { y: 2 }, { y: -1 }, { y: -1 }], { beat: STEP, channel: 'cast' });
}

// The end of a match that you did not win.
let danger: number | undefined, fate: { how: 'loss' | 'draw'; square?: number; seat?: { src: string; box: DOMRect } } | undefined;
/** Before the page takes your king away: where he sat, and the square on which he fell. */
function ended({ result, how }: DramaEvents['matchEnd']): void {
  const bust = kingOf(true)?.bust;
  fate = result === 'win' ? undefined : { how: result, square: how === 'checkmate' ? danger : undefined, seat: (how !== 'checkmate' || result === 'draw') && bust ? { src: bust.src, box: bust.getBoundingClientRect() } : undefined };
  stop();
}
/** With the verdict: your crown goes to the rival, who is glad of it, and your king goes down behind the table. A draw: both nod, and each keeps his crown. */
export function fateOfKings(): void {
  const now = fate, rival = kingOf(false); fate = undefined;
  if (!now || !table?.isConnected || !pixel() || still() || second()) return;
  const { seat } = now, draw = now.how === 'draw', square = now.square === undefined ? null : table.querySelector(`.play-square[data-square="${now.square}"]`);
  if (seat) {
    const { box } = seat, out = table.getBoundingClientRect(), him = part('motion-king'), picture = new Image(), goes = begin(), plate = table.querySelector('.play-result h3')?.getBoundingClientRect(), inTheWay = plate && plate.left < box.right && plate.top < box.bottom;
    picture.src = draw ? seat.src : seat.src.replace(/(?<!-bare)\.webp$/, '-bare.webp'); him.append(picture); table.append(him); nodes.add(him);
    Object.assign(him.style, { left: `${box.left - out.left}px`, top: `${box.top - out.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    // On a phone the verdict stands where he sat: he goes at once.
    poses(him, (inTheWay ? [16, 40] : draw ? [1, 2, 2, 1, 0, 0, 12, 26, 44] : [1, 3, 3, 3, 3, 3, 12, 26, 44]).map(y => ({ y, cut: [0, -9, y, -9] })), { beat: STEP, done: () => { goes(); him.remove(); nodes.delete(him); } });
  }
  if (rival && draw) act(rival, 'alarm', leanActs(1));
  if (!rival || draw || !square && !seat) return;
  const crown = part('motion-crown'), HIGH = 21, from = square ? spot(square, .1) : { x: seat!.box.left + seat!.box.width / 2, y: seat!.box.top + HIGH / 2 * unit() };
  glint(from.x + 10 * unit(), from.y);
  rival.due++; acting.add(rival);
  fly(from, spot(rival.bust, .4), crown, arrived => { rival.due = Math.max(0, rival.due - 1); if (arrived && rival.bust.isConnected) act(rival, 'answer', answerActs(roomOver(rival))); }, { wide: 35, high: HIGH, beats: 14, lead: square ? 3 : 7 });
}

function alarm(own: boolean): void {
  if (!table?.isConnected || !pixel() || still() || table.dataset.finale) return;
  const king = kingOf(own), other = kingOf(!own);
  if (king && (king.busy || king.due)) king.after = () => alarm(own);
  else if (king) act(king, 'alarm', alarmActs(roomOver(king)));
  if (other && !other.busy && !other.due) act(other, 'alarm', leanActs(own ? 1 : -1));
}

/** Your king stands up when your turn comes and sits back when it goes. kings.css holds where he rests. */
function changeTurn(screen: HTMLElement, waits: boolean): void {
  const bust = screen.querySelector<HTMLImageElement>('.play-own > .own-bust');
  if (bust?.offsetWidth && pixel()) poses(bust, waits ? [{ y: -3 }, { y: 1 }] : [{ y: 1 }, { y: -2 }], { channel: 'turn' });
}

function prepare(): void {
  if (!table?.isConnected || !pixel() || still()) return;
  for (const own of [true, false]) { const king = kingOf(own); if (king) prepareKing(king.bust); }
}
// The picture of a coin is made while the piece still walks to its capture.
const coming = ({ captured }: DramaEvents['moveStaged']) => { prepare(); for (const piece of captured) prepareCoin(piece); };
onDrama('moveStaged', coming);
onDrama('replyMove', coming);
onDrama('contact', struck);
onDrama('undo', returned);
onDrama('powerCast', cast);
onDrama('check', ({ yours, square }) => { if (yours) danger = square; });
onDrama('matchEnd', ended);
onDrama('matchLeft', stop);
onDrama('matchStart', () => { setTimeout(prepare, 1200); });

/** `screen` is the match that is played now. The board tells a check on the ring of the king, at the moment that it shows it. */
export function watchKings(screen: HTMLElement): void {
  stop(); table = screen;
  let waits: boolean | undefined;
  new MutationObserver(records => {
    if (!screen.isConnected) return;
    const now = screen.dataset.tray === 'wait';
    if (now !== waits) { const first = waits === undefined; waits = now; if (!first && screen.hasAttribute('data-log')) changeTurn(screen, now); }
    const ring = records.find(({ target, attributeName, oldValue }) => attributeName === 'data-check' && oldValue === 'false' && (target as HTMLElement).matches('.play-seat-ring[data-check=true]'))?.target as HTMLElement | undefined;
    if (ring && !quiet) alarm(!!ring.closest('.play-own'));
  }).observe(screen, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-tray', 'data-check'] });
}
