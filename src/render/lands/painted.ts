import { fitting, PAINT_LIMIT, matchFit, type MatchFit } from './fit';
import { LAPTOP, type Panorama } from './wide';
import { lookOf } from './look';
import type { LandName } from './pick';
import { barAsked, swordAsked } from './bar-asked';
import { focusDepth, lightStone, quietRim } from './focus';

/** Boards that a painter drew whole: the place, the 64 squares, the frame and its letters. Saar approved all six on 26 December. A trial beside `?land=`: `&boards=new`.
 * These are source dimensions. fit.ts maps the phone and window cameras to them. */
const SIZES: readonly string[] = ['718x937', '585x1266', '540x960'];
/** The wide places are rough stand-ins that are not in the repository, so they need a word of their own: `&bar=c&wide=rough`. */
const wideAsked = () => barAsked() && new URLSearchParams(globalThis.location?.search ?? '').get('wide') === 'rough';
/** Large screens, only with the bar under the board (`&bar=c`): the place goes on to both sides. */
const WIDE: Partial<Record<LandName, readonly string[]>> = { flame: ['1440x900', '1920x1080'] };
/** The edge of light with which the element of a winner comes over the board: fire, the sun, ice, a lantern, the night, young leaves. */
const FRONTS: Record<LandName, readonly [number, number, number]> = { flame: [1, .72, .24], sky: [1, .95, .76], frost: [.91, .985, 1], spirit: [1, .84, .58], shadow: [.78, .6, 1], earth: [.78, .9, .36] };
export const paintedAsked = (search: string = globalThis.location?.search ?? ''): boolean => /^(new|lower)$/.test(lookOf(search).get('boards') ?? '');
/** With `&boards=lower` the board stands as many dots lower as here, so that the large King opposite has room above it. Only the place is drawn again; the squares and the frame are the same. */
export const LOWER: Partial<Record<LandName, Partial<Record<string, number>>>> = Object.fromEntries((['flame', 'sky', 'frost', 'spirit', 'shadow', 'earth'] as const).map(name => [name, { '718x937': 42 }]));
export const lowerAsked = (search: string = globalThis.location?.search ?? ''): boolean => lookOf(search).get('boards') === 'lower';
const asked = paintedAsked();
export const hasPainting = (name: LandName, cols: number, rows: number): boolean => asked && name in FRONTS && (SIZES.includes(`${cols}x${rows}`) || wideAsked() && !!WIDE[name]?.includes(`${cols}x${rows}`));

/** In a window with drawings the table stays dark until its place hangs there, so nobody sees another board first and nothing jumps (lands.css, [data-drawings]). */
if (asked && typeof document !== 'undefined') {
  if (barAsked()) document.documentElement.style.setProperty('--kd-dark', fitting() ? `${PAINT_LIMIT}ms` : '12s');
  const note = () => document.documentElement.toggleAttribute('data-drawings', fitting() ? !!matchFit(innerWidth, innerHeight, devicePixelRatio) : SIZES.includes([innerWidth, innerHeight].map(side => Math.ceil(side * devicePixelRatio / 2)).join('x')));
  note(); addEventListener('resize', note);
}

export interface Sheet { width: number; height: number; data: Uint8Array<ArrayBuffer> }
export interface Painting {
  name: LandName; cols: number; rows: number;
  /** So many dots lower than in the first drawing the board stands. */
  drop: number;
  /** It has the new edge, and with it a living place (living/pace.ts). */
  edged: boolean;
  /** One dot in CSS pixels, and the row of the upper edge of the frame: the King opposite stands behind it. */
  dot: number; edge: number;
  fit?: MatchFit;
  /** The place with what stands in its lower corners: both stay when the board of a winner comes. */
  panorama?: Panorama;
  view: HTMLCanvasElement | HTMLImageElement; squares: Sheet;
  /** The frame, and the letters for White and for Black. */
  frame: HTMLCanvasElement; rim: Sheet; letters: Sheet; turned: Sheet;
  /** The frame before a large King: what of it rises beside him, a chain or a post, stands behind him and is not in here. */
  near?: Sheet;
  front: readonly [number, number, number];
  /** The board of the winner, and for each dot the part of the way, 0 to 1, at which it becomes his. */
  next?: Painting; when?: Float32Array<ArrayBuffer>;
}
/** The painted board of this match. The land hangs it up, the board (PixelCourt.ts) shows its squares and its frame below the figures. */
export const wall: {
  now?: Painting;
  /** The living place shows the edge itself, so the board leaves it out while its camera rests. */
  bare?: boolean;
} = {};

type Plate = HTMLImageElement | HTMLCanvasElement;
const lay = (images: Plate[], drop = 0, laptop = false, finish?: (image: ImageData) => void): [HTMLCanvasElement, Sheet] => {
  const canvas = document.createElement('canvas');
  const width = canvas.width = laptop ? 718 : 'naturalWidth' in images[0] ? images[0].naturalWidth : images[0].width;
  const height = canvas.height = laptop ? 937 : 'naturalHeight' in images[0] ? images[0].naturalHeight : images[0].height;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!; for (const image of images) pen.drawImage(image, laptop ? -LAPTOP.left : 0, laptop ? -LAPTOP.top : drop);
  const image = pen.getImageData(0, 0, width, height);
  if (finish) { finish(image); pen.putImageData(image, 0, 0); }
  return [canvas, { width, height, data: new Uint8Array(image.data.buffer) }];
};
const pictures = new Map<string, Promise<HTMLImageElement>>();
const picture = (file: string) => pictures.get(file) ?? pictures.set(file, new Promise<HTMLImageElement>((done, fail) => {
  const image = new Image();
  image.onload = () => done(image); image.onerror = fail;
  image.src = `/ui/lands/boards/${file}.webp`;
}).then(async image => { await image.decode?.(); return image; }).catch(error => { pictures.delete(file); throw error; })).get(file)!;

/** The new edge of the board (approved 26 December) takes the place of the frame and of what stands in the lower corners. Its picture is drawn where the lower board stands, so it never moves. */
const edged = (cols: number, rows: number, drop: number | undefined) => lowerAsked() && swordAsked() && (cols === 718 && rows === 937 && drop === 42 || cols === 585 && rows === 1266 && !drop);
const layers = (lower: string, edge: boolean) => [`${lower}view`, 'squares', edge ? 'edge' : 'frame', 'letters', 'letters-black', ...edge ? [] : [`${lower}front`]];
const lowerOf = (name: LandName, cols: number, rows: number, drop: number | undefined) => drop && drop === LOWER[name]?.[`${cols}x${rows}`] ? 'lower-' : ''; // a winner brings only his frame and his squares, and they only move
function filesOf(name: LandName, cols: number, rows: number, drop: number, wide: boolean) {
  const folder = `${name}/${cols}x${rows}`;
  if (wide) return [`${name}/laptop/view`, `${folder}/squares`, `${name}/laptop/edge`, `${folder}/letters`, `${folder}/letters-black`, `${name}/laptop/mantle`];
  return layers(lowerOf(name, cols, rows, drop), edged(cols, rows, drop)).map(layer => `${folder}/${layer}`);
}
/** Asks for the pictures before the board does. */
export function readyPainting(name: LandName, cols: number, rows: number, wide = false): Promise<HTMLImageElement[]> {
  const drop = lowerAsked() ? LOWER[name]?.[`${cols}x${rows}`] ?? 0 : 0;
  return Promise.all(filesOf(name, cols, rows, drop, wide).map(picture));
}
export async function openPainting(name: LandName, cols: number, rows: number, dot: number, drop = 0, wide = false): Promise<Painting> {
  const own = edged(cols, rows, drop);
  const [view, squares, frame, letters, turned, front] = await Promise.all(filesOf(name, cols, rows, drop, wide).map(picture));
  const mount = lay([frame], own ? 0 : drop, false, own ? image => {
    quietRim(image);
    focusDepth(image, 'rim');
  } : undefined);
  const [whole, rim] = wide ? lay([mount[0]], 0, true) : mount;
  let edge = 0;
  while (edge < rows - 1 && rim.data[(edge * cols + (cols >> 1)) * 4 + 3] < 128) edge++;
  const panorama = wide ? { edge: mount[0], mantle: front } : undefined;
  const place = wide || own || swordAsked() && drop && cols === 718 && rows === 937 ? view : lay([view, front])[0];
  const ground = lay([squares], drop)[1];
  if (own) { lightStone(ground, name); focusDepth(ground, 'stone'); }
  return { name, cols, rows, drop, edged: own, dot, edge, front: FRONTS[name], view: place, panorama,
    frame: whole, rim, squares: ground, letters: lay([letters], drop)[1], turned: lay([turned], drop)[1] };
}

const chance = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Round tufts, 0 to 1, one for each unit. */
function tuft(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), soft = (v: number) => v * v * (3 - 2 * v), u = soft(x - i), v = soft(y - j);
  return (chance(i, j) * (1 - u) + chance(i + 1, j) * u) * (1 - v) + (chance(i, j + 1) * (1 - u) + chance(i + 1, j + 1) * u) * v;
}
/** How the winner's board spreads. Over the squares goes one front, from his side to the far side, in round tufts and first in the middle, where he stands.
 * His frame starts before him, runs both ways and closes behind the King who fell. `court` gives the place of a dot on the board: -1 to 1 from left to right and from the far to the near edge. */
export function arrivals({ cols, rows, squares }: Pick<Painting, 'cols' | 'rows' | 'squares'>, court: (x: number, y: number) => readonly [number, number]): Float32Array<ArrayBuffer> {
  const when = new Float32Array(cols * rows);
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const [a, b] = court(x + .5, y + .5);
    if (squares.data[i * 4 + 3] > 127) {
      const across = a * 4, up = (1 - b) * 4, late = .55 * Math.abs(across) + tuft(across * 1.7 + 40, up * 1.7) * 1.1 + tuft(across * 4.3 + 40, up * 4.3) * .5 + (tuft(across * 13 + 90, up * 13) - .5) * .26 + (tuft(across * 31 + 200, up * 31) - .5) * .1;
      when[i] = Math.min(.995, Math.max(.001, (up + late) / 12.4));
    } else when[i] = Math.min(.995, Math.max(.001, Math.abs(Math.atan2(a, b)) / Math.PI + (tuft(x / 5, y / 5) - .5) * .008)); // above the horizon of the board there is no frame
  }
  return when;
}
