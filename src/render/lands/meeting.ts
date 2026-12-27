import { versus } from '../onepixel/paint';
import type { LandName } from './pick';
import { around, SIZE, type Laid, type Scene } from './scene';
import { SCENES } from './scenes';
import { paintStand, standFiles } from './stand';
import './meeting.css';

/** Before a match the two Kings stand before the wonder of the land in which they will play. One camera looks at Kings, land and words: it stands far or near, never between,
 * and all that it shows grows by the same whole number. Far, one pixel is as large as in the match. So the scene starts and ends in the pixels of the match. */

/** Rows between the foot of the wonder and the soles of the Kings; rows of dark stone under them, where their names stand; rows of its uneven lower edge. */
const GAP = 24, STONE = 78, EDGE = 6;

const light = (hex: string) => { const n = parseInt(hex, 16); return .3 * (n >> 16) + .59 * (n >> 8 & 255) + .11 * (n & 255); };
/** A number that looks thrown, and is the same at every visit. */
const roll = (n: number) => { const v = Math.sin(n * 91.7 + 7.3) * 43758.5; return v - Math.floor(v); };

/** Stones of uneven length: the first column, the row of the upper edge above the soles, the row of the lower edge. */
interface Stone { x: number; w: number; up: number; down: number }
export function stones(cols: number): Stone[] {
  const out: Stone[] = [];
  for (let x = 0, k = 0; x < cols; k++) { const w = 7 + Math.floor(roll(k) * 24); out.push({ x, w, up: 6 + Math.max(0, Math.floor(roll(k + 50) * 5) - 2), down: Math.round((roll(k + 90) - .5) * 2 * (EDGE - 2)) }); x += w; }
  return out;
}

/** The drawings one over the other, block for block. The landmark lies over the edges of its neighbours, and the land in front over the empty rows below them all. */
export function layDown(g: CanvasRenderingContext2D, laid: readonly Laid[], images: ReadonlyMap<string, HTMLImageElement>, scene: Scene): void {
  const front = (tile: Laid) => tile.tile === 'down';
  for (const tile of [...laid.filter(front), ...laid.filter(t => !front(t))].reverse()) {
    const image = images.get(tile.tile)!, [w, h] = SIZE[tile.tile], cut = tile.tile === 'down' ? scene.cut : 0;
    g.save(); g.translate(tile.x + (tile.flip ? w : 0), tile.y + cut); g.scale(tile.flip ? -1 : 1, 1); g.drawImage(image, 0, cut, w, h - cut, 0, 0, w, h - cut); g.restore();
  }
}

/** The whole picture in the pixels of the match: `middle` is the column between the Kings, `soles` the row under their feet. */
function paint(canvas: HTMLCanvasElement, scene: Scene, images: ReadonlyMap<string, HTMLImageElement>, middle: number, soles: number): void {
  const { width: cols, height: rows } = canvas, g = canvas.getContext('2d')!, foot = soles - GAP;
  g.imageSmoothingEnabled = false; g.fillStyle = scene.sky; g.fillRect(0, 0, cols, rows); g.fillStyle = scene.ground; g.fillRect(0, foot, cols, rows);
  layDown(g, around('wide', middle, foot - SIZE.wide[1], cols, rows, scene), images, scene);
  const below = soles + STONE - EDGE; // the land goes on below the stone
  g.fillRect(0, soles, cols, rows);
  layDown(g, around('wide', middle, below + scene.lift - SIZE.wide[1], cols, rows, scene).filter(t => t.tile === 'down'), images, scene);
  const dark = light(scene.ground.slice(1)), tones = scene.inks.split(' ').filter(i => light(i) > dark + 5 && light(i) < dark + 34).sort((a, b) => light(a) - light(b)), [joint, rim] = [tones[0], tones[tones.length >> 1]].map(t => t ? '#' + t : scene.ground);
  stones(cols).forEach(({ x, w, up, down }, k) => {
    g.fillStyle = scene.ground; g.fillRect(x, soles - up, w, STONE + up + down);
    g.fillStyle = rim; g.fillRect(x, soles - up, w, 1); g.fillStyle = joint; g.fillRect(x, soles - up + 1, 1, up + 3 + Math.floor(roll(k + 130) * 8));
  });
}

let seal = '';
function sealed(): string {
  if (seal) return seal;
  const { w, h, data } = versus(), canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; canvas.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0);
  return seal = `url(${canvas.toDataURL()})`;
}

/** The tall picture of a King has 160 rows, and the widest one 119 columns. */
const KING = [119, 160], STEP = 84;
/** The middle of each line of words on a painted stand, in rows under the soles. */
const ROWS = [12, 29, 46];
/** The last painted stand: a second match in the same place shows it at once. */
let stood: { key: string; canvas: HTMLCanvasElement } | undefined;
/** How near the camera comes: as near as today (two CSS pixels for each one of a King), or less, so that two Kings stand side by side in the window. */
export const nearest = (one: number, width: number, height: number): number => Math.max(1, Math.min(Math.round(2 / one), Math.floor(width * .97 / (KING[0] * 2 + 4) / one), Math.floor(height * .5 / KING[1] / one)));
/** How far a part still is from its place while it comes in, right and down. */
function drift(part: HTMLElement, stage: HTMLElement): [number, number] {
  let x = 0, y = 0;
  for (let on: HTMLElement | null = part; on && on !== stage; on = on.parentElement) {
    const { transform, translate } = getComputedStyle(on), [right, down] = translate.split(' ').map(v => parseFloat(v) || 0), matrix = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform) : undefined;
    x += (matrix?.m41 ?? 0) + (right ?? 0); y += (matrix?.m42 ?? 0) + (down ?? 0);
  }
  return [x, y];
}
/** Puts the meeting of the Kings (`.play-versus`, play/main.ts) into the land `name`. `one` is a pixel of the match in CSS pixels. `far`: it follows a match, so the camera starts far away. `painted`: the board of this match is a painted one. */
export function meet(card: HTMLElement, name: LandName, one: number, far: boolean, picture: (file: string) => Promise<HTMLImageElement>, painted = false): void {
  const scene = SCENES[name], stage = card.querySelector<HTMLElement>('.vs-stage'), figures = [...card.querySelectorAll<HTMLElement>('.vs-fig')], box = card.getBoundingClientRect();
  if (!scene || !stage || figures.length < 2 || card.dataset.meets || !box.width) return;
  const near = nearest(one, box.width, box.height), dot = near * one;
  for (const [key, value] of Object.entries({ '--meet-sky': scene.sky, '--meet-ground': scene.ground, '--meet-seal': sealed(), '--dot': `${dot}px`, '--near': `${near}`, '--zoom': `${near}` })) card.style.setProperty(key, value);
  card.dataset.meets = name; // from here on the rules of meeting.css hold, and everything is measured with them
  // One point stands still when the camera moves: between the Kings, under their soles. Everything lies on pixels counted from it.
  const own = stage.getBoundingClientRect(), middle = Math.round((box.left + box.width / 2) / one), soles = Math.round(figures[0].getBoundingClientRect().bottom / one), [ox, oy] = [middle * one, soles * one];
  const snap = (part: HTMLElement, x: number, y: number, row?: number) => { const [right, down] = drift(part, stage); x -= right; y -= down; const [dx, dy] = [Math.round((x - ox) / dot) * dot - x + ox, (row ?? Math.round((y - oy) / dot)) * dot - y + oy].map(d => +d.toFixed(4)); part.style.position = 'relative'; part.style.left = `${dx}px`; part.style.top = `${dy}px`; };
  const kings = figures.map(figure => figure.querySelector<HTMLElement>('.king-portrait'));
  const stand = () => figures.forEach((figure, k) => { const king = kings[k]; figure.style.left = figure.style.top = ''; const at = figure.getBoundingClientRect(); if (!king) return; const { left, width } = getComputedStyle(king); snap(figure, at.left + parseFloat(left) - parseFloat(width) / 2, at.bottom); });
  stand();
  const words = () => { for (const word of stage.querySelectorAll<HTMLElement>('.vs-mark, .vs-king, .vs-power, .vs-who')) {
    word.style.left = word.style.top = ''; const range = document.createRange(); range.selectNodeContents(word); const at = word.matches('.vs-mark') ? word.getBoundingClientRect() : range.getClientRects()[0]; if (!at) continue;
    // A painted stand has 53 dark rows for the words: the name, the power and the player have their rows there.
    const line = painted ? [...word.closest('.vs-side')?.querySelectorAll('.vs-king, .vs-power, .vs-who') ?? []].indexOf(word) : -1;
    snap(word, at.left, at.top, line < 0 ? undefined : Math.round(ROWS[Math.min(line, 2)] - at.height / 2 / dot));
  } };
  words();
  // Once more with the true letters, and with the pictures of the Kings: a King of an odd width stands half a pixel beside the grid until his width is known.
  const settle = () => { if (!card.isConnected || card.dataset.door) return; if (card.hasAttribute('data-far')) { setTimeout(settle, STEP); return; } stand(); words(); };
  void Promise.all([...["700 16px 'KD Title 16'", "700 14px 'KD Text 14'"].map(face => document.fonts.load(face)), ...kings.map(async king => {
    const file = king && /url\("(.+?)"\)/.exec(getComputedStyle(king).content)?.[1]; if (!file) return; const image = new Image(); image.src = file; await image.decode();
  })]).then(() => requestAnimationFrame(settle), settle);
  stage.style.transformOrigin = `${ox - own.left}px ${oy - own.top}px`;
  const zoom = (n: number) => { card.style.setProperty('--zoom', `${n}`); card.toggleAttribute('data-far', n < near); };
  // A painted stand is as wide as the window seen from near. From far its edges would show it a second time, turned round.
  if (painted) card.dataset.painted = '';
  if (far && !painted) for (let n = 1; n <= near; n++) { if (n === 1) zoom(1); else setTimeout(() => { if (!card.dataset.door) zoom(n); }, STEP * n); }
  const canvas = document.createElement('canvas'); canvas.className = 'kd-meet'; canvas.ariaHidden = 'true'; canvas.width = Math.ceil(box.width / one) + 1; canvas.height = Math.ceil(box.height / one) + 1;
  Object.assign(canvas.style, { width: `${canvas.width * one}px`, height: `${canvas.height * one}px`, transformOrigin: `${ox - box.left}px ${oy - box.top}px` });
  const key = [name, canvas.width, canvas.height, near, middle, soles, box.left, box.top].join();
  if (painted && stood?.key === key) { card.prepend(stood.canvas); return; }
  const parts = ['wide', 'side', 'up', 'down'], files = painted ? standFiles(name) : parts.map(part => `pixel/${name}-${part}`);
  void Promise.all(files.map(async file => { const image = await picture(file); await image.decode?.(); return image; })).then(all => {
    if (!card.isConnected) return;
    const at = [middle - Math.round(box.left / one), soles - Math.round(box.top / one)] as const;
    if (painted) { paintStand(canvas, name, all, ...at); stood = { key, canvas }; } else paint(canvas, scene, new Map(parts.map((part, k) => [part, all[k]])), ...at);
    card.prepend(canvas);
  }, () => {}); // without the drawings the sky and the ground of the land stay
}
