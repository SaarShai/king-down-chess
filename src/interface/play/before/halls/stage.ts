// Draws the hall that moves (sheet.ts) over the picture of the page. It runs in halls.worker.ts, away from the page.
import { FOOT, H, STEP_MS, STEPS, TOP, W, type Hall, type Room } from './sheet';
import { columns, rows } from './phone-room';
import { PHONE_ROOM, WIDE_ROOM } from './place';
import type { Ask, HallName, Tell } from './halls.worker';

/** The halls that can move. Another king keeps his still picture. */
const OPEN: Partial<Record<HallName, () => Promise<new (room: Room) => Hall>>> = {
  frost: () => import('./frost').then(m => m.Frost),
  flame: () => import('./flame').then(m => m.Flame),
  spirit: () => import('./spirit').then(m => m.Spirit),
  earth: () => import('./earth').then(m => m.Earth),
  sky: () => import('./sky').then(m => m.Sky),
  shadow: () => import('./shadow').then(m => m.Shadow),
};
/** The dots of a picture as they were painted, without a colour profile. */
async function dots(file: string): Promise<Uint32Array> {
  const answer = await fetch(`/ui/lands/${file}.webp`, { priority: 'low' } as RequestInit); if (!answer.ok) throw new Error(file);
  const image = await createImageBitmap(await answer.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = image, pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0); image.close(); return new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer);
}
/** A dot of a canvas (blue above) as a colour, and back. */
const colour = (dot: number) => (dot & 255) << 16 | dot & 0xff00 | dot >> 16 & 255, dot = (c: number) => (0xff000000 | (c & 255) << 16 | c & 0xff00 | c >> 16) >>> 0;

/** `halls/alive/<king>` has two pictures, one below the other, each as high as the room: the room behind the king where it differs from the painting, and where the king stands (white). */
async function room(name: HallName, phone: boolean): Promise<Room> {
  const [scene, more] = await Promise.all([dots(`halls/${name}`), dots(`halls/alive/${name}`)]), base = Int32Array.from(scene, colour), empty = base.slice(), king = new Uint8Array(W * H), first = TOP * W, size = (FOOT - TOP) * W;
  for (let i = 0; i < size; i++) { const c = colour(more[i]); if (c) empty[first + i] = c; if (more[size + i] & 255) king[first + i] = 1; }
  // On a phone the king is larger than his room: there the whole room moves, and the picture of the page says what stands before it. The Flame King covers his own place.
  return phone && name !== 'flame' ? { base: empty, empty, king: new Uint8Array(W * H) } : { base, empty, king };
}

/** A drawing may take so long, of the 42 ms until the next one. Else the hall would keep a slow device busy without an end, and not even look smooth: there the painting stands still.
 * The first drawings, which are measured, take about a third longer than the later ones: 33 here is about 25 later. */
const SLOW_MS = 33;
const near = (p: number, q: number) => Math.abs((p & 255) - (q & 255)) + Math.abs((p >> 8 & 255) - (q >> 8 & 255)) + Math.abs((p >> 16 & 255) - (q >> 16 & 255)) < 13;
let covered: Uint8Array | undefined, page: Uint32Array | undefined, painting: Uint32Array | undefined, running = false, timer = 0, show = () => {}, wind = () => {};
function cover(): void { if (!page || !painting) return; covered ??= new Uint8Array(painting.length); for (let i = 0; i < covered.length; i++) covered[i] = near(page[i], painting[i]) ? 0 : 1; }
const tell = (what: Tell) => (self as unknown as { postMessage(what: Tell): void }).postMessage(what);

async function start({ name, phone, sheet }: NonNullable<Ask['hall']>): Promise<void> {
  const [Made, made, scene, mask] = await Promise.all([OPEN[name]!(), room(name, phone), dots(phone ? `match/phone/rival-${name}` : `halls/${name}`), phone ? dots(`halls/alive/${name}-phone`) : undefined]);
  const { y: top, w, h } = phone ? PHONE_ROOM : WIDE_ROOM, pen = sheet.getContext('2d')!, out = pen.createImageData(w, h), to = new Uint32Array(out.data.buffer), hall = new Made(made), { base, lock } = hall;
  /** The dot of the room for each dot of the page; -1: nothing moves here. */
  const from = new Int32Array(w * h); for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const at = v * w + u, i = phone ? rows[v] * W + columns[u] : (TOP + v) * W + u; from[at] = lock[i] || mask && !(mask[at] & 255) ? -1 : i; }
  painting = scene.slice(top * w, (top + h) * w); cover(); const began = performance.now(); let last = -1, took = 0;
  show = () => { const now = hall.current; for (let at = 0; at < to.length; at++) { const i = from[at], c = i < 0 || covered?.[at] ? -1 : now[i]; to[at] = c < 0 || c === base[i] ? 0 : dot(c); } pen.putImageData(out, 0, 0); };
  const draw = () => {
    const n = Math.floor((performance.now() - began) / STEP_MS) % STEPS; if (n === last) return; hall.frame(n); show(); if (last < 0) tell({ ready: true }); last = n;
  };
  // Nobody sees these: three drawings to warm up, three to measure.
  for (let n = 0; n < 6; n++) { const t = performance.now(); hall.frame(n); show(); if (n > 2) took += (performance.now() - t) / 3; }
  tell({ took }); if (took > SLOW_MS) return tell({ failed: true, slow: true });
  wind = () => { clearInterval(timer); if (running) { timer = setInterval(draw, STEP_MS / 2) as unknown as number; draw(); } }; wind();
}
/** One word from the page. */
export function hear(data: Ask): void {
  if (data.run !== undefined && data.run !== running) { running = data.run; wind(); } // no clock runs while the page is hidden
  if (data.page) { page = new Uint32Array(data.page); cover(); show(); }
  if (data.hall) void start(data.hall).catch(() => tell({ failed: true }));
}
