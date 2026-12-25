/**
 * The two kings live through the match. A captured piece flies to the king who captured, as a gold coin with its head on it,
 * and his crown jumps; the other king winces. A king in check starts up. The king whose turn it is stands taller.
 * It only shows what the board has told already (drama.ts) and holds nothing back: any touch ends it at its last state.
 */
import { onDrama, type DramaEvents } from '../play/drama';
import { pieceArt } from '../play/piece-art';
import { living } from '../../render/pixel/cast/switch';
import { fast, held, onTouch, pixel, poses, settle, still, unit, whole, type Pose } from './play';
import { STEP } from './times';
import './kings.css';

/** One drawn pose, in art pixels: `x`, `y` move the king, `cx`, `cy` move his crown from its place on his head. */
export interface Act { x?: number; y?: number; cx?: number; cy?: number }
interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/** The coin hops off its square and flies to the king: from `dx`, `dy` art pixels away to 0, 0. Each place stands one STEP. */
export function facePath(dx: number, dy: number): Pose[] {
  const HOP = [4, 6], FLY = 7, top = dy - HOP.at(-1)!;
  return [...HOP.map(up => ({ x: dx, y: dy - up })), ...Array.from({ length: FLY }, (_, i) => {
    const k = (i + 1) / FLY, left = 1 - k ** 1.25;
    return i === FLY - 1 ? { x: 0, y: 0 } : { x: Math.round(dx * left), y: Math.round(top * left - 10 * Math.sin(Math.PI * k)) };
  })];
}
/** Two living figures meet: the coin waits until the captured one goes down, so that his face is seen. */
export const FALLS = 460;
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
  const { canvas, pen } = sheet(Math.ceil(image.naturalWidth / cell), Math.ceil(image.naturalHeight / cell));
  pen.drawImage(image, 0, 0, canvas.width, canvas.height); return pen.getImageData(0, 0, canvas.width, canvas.height);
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
  if (!pixel() || still() || coins.has(key)) return;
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

/** The coin of a captured piece on its way from its square to the king, and its fall behind him. */
function fly(square: Element, goal: Element, coin: HTMLCanvasElement, arrive: () => void, back = false): void {
  const from = square.getBoundingClientRect(), to = goal.getBoundingClientRect(), box = table!.getBoundingClientRect(), u = unit(), goes = begin();
  const x = whole(to.left + to.width / 2 - box.left), y = whole(to.top + to.height / 2 - box.top);
  const way = facePath(Math.round((from.left + from.width / 2 - box.left - x) / u), Math.round((from.top + from.height * (living ? .62 : .3) - box.top - y) / u));
  // Undo: the short way back, and it is over when it stands on its square.
  const path = back ? way.slice(1).reverse().filter((_, i) => i % 2 === 1) : way;
  const node = part('motion-spoil'), face = sheet(FINE, FINE), sparks = [part('motion-spark'), part('motion-spark')];
  face.pen.drawImage(coin, 0, 0); face.canvas.style.width = face.canvas.style.height = `${COIN * u}px`; node.append(face.canvas);
  // Until the coin starts, nothing of it is seen.
  const wait = back || !living ? 0 : FALLS * (fast() ? .5 : 1), later = wait ? { delay: wait, rest: true } : {}, shown = (list: readonly Pose[]) => list.map(pose => ({ ...pose, seen: true }));
  const put = (thing: HTMLElement, size: number) => Object.assign(thing.style, { left: `${x - size / 2 * u}px`, top: `${y - size / 2 * u}px`, visibility: wait ? 'hidden' : '' });
  put(node, COIN); node.style.width = node.style.height = `${COIN * u}px`;
  for (const spark of sparks) put(spark, 2);
  for (const thing of [...sparks, node]) { nodes.add(thing); table!.append(thing); }
  const gone = (thing: HTMLElement) => { thing.remove(); nodes.delete(thing); };
  sparks.forEach((spark, i) => poses(spark, shown(path.map((_, at) => { const { x = 0, y = 0 } = path[Math.max(0, at - 1 - i)]; return { x: x + (i ? -3 : 2), y: y + 2 + i }; })), { beat: STEP, ...later, done: () => gone(spark) }));
  poses(node, shown(path), { beat: STEP, ...later, done: () => {
    if (!goes() || back) { gone(node); return; }
    const falls = begin();
    poses(node, shown(DROP), { beat: STEP, done: () => { falls(); gone(node); } });
    arrive();
  } });
}

function struck({ by, yours, captured }: DramaEvents['contact']): void {
  if (!table?.isConnected || !pixel() || still() || captured.side === by || table.dataset.finale) return;
  const winner = kingOf(yours), loser = kingOf(!yours), square = table.querySelector(`.play-square[data-square="${captured.square}"]`);
  if (loser && loser.busy !== 'wince') {
    const at = square?.getBoundingClientRect(), him = loser.bust.getBoundingClientRect();
    act(loser, 'wince', winceActs(at && at.left + at.width / 2 > him.left + him.width / 2 ? -1 : 1));
  }
  const goal = winner?.bust ?? table.querySelector<HTMLElement>(yours ? '.match-scroll' : '.foe-scroll'), coin = coins.get(coinKey(captured));
  if (!goal?.offsetWidth || !square || !coin) { prepareCoin(captured); if (winner) act(winner, 'answer', answerActs(roomOver(winner))); return; }
  if (winner) { winner.due++; acting.add(winner); }
  fly(square, goal, coin, () => { if (!winner) return; winner.due = Math.max(0, winner.due - 1); if (winner.bust.isConnected) act(winner, 'answer', answerActs(roomOver(winner))); });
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
    if (square && coin) fly(square, goal, coin, () => {}, true);
  }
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
onDrama('matchEnd', stop);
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
