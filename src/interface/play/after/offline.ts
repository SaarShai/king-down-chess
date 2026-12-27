import './offline.css';
import { ready, write } from '../page/letters';
import { reducedMotion } from '../fx';


const PAPER = '/ui/lands/sword/cloth/offline.webp', AT = [251, 84] as const, ROLL = 36, OPEN = 104;
/** How far the match is on its way to the dark, in parts of 158, one step for each sixtieth of a second. Then how far each roll stands from the middle. */
const FALL = [0, 4, 13, 26, 42, 60, 79, 98, 116, 132, 145, 154, 158], ROLLS = [0, 3, 12, 27, 45, 64, 79, 90, 97, 101, 103, OPEN];
/** The light of a dot in the dark, for the lights 0, 32, 64 … 255 in the day: a bright one loses more than a dark one, and black stays black. */
export const DUSK = [0, 28, 54, 78, 100, 121, 142, 160, 177].map(light => light / 255);
/** The curve for one step of the way, from the day to the dusk. */
export const curve = (part: number) => DUSK.map((light, n) => +(n / 8 * (1 - part) + light * part).toFixed(4));
const TINT = .22;

const SVG = 'http://www.w3.org/2000/svg';
let filter: { colour: Element; curves: Element[] } | undefined;
/** The dusk is a filter of the browser on the whole match: every dot keeps its place. */
function dusk(part: number): void {
  if (!filter) {
    const make = (name: string, set: Record<string, string>, ...inside: Element[]) => { const made = document.createElementNS(SVG, name); for (const [key, value] of Object.entries(set)) made.setAttribute(key, value); made.append(...inside); return made; };
    const colour = make('feColorMatrix', { type: 'saturate' }), curves = ['R', 'G', 'B'].map(name => make(`feFunc${name}`, { type: 'table' }));
    document.body.append(make('svg', { width: '0', height: '0', 'aria-hidden': 'true', class: 'after-dusk' }, make('filter', { id: 'after-dusk', x: '0', y: '0', width: '1', height: '1', 'color-interpolation-filters': 'sRGB' }, colour, make('feComponentTransfer', {}, ...curves)))); filter = { colour, curves };
  }
  filter.colour.setAttribute('values', String(1 - TINT * part)); for (const one of filter.curves) one.setAttribute('tableValues', curve(part).join(' '));
}

let shown: { game: HTMLElement; go(): void } | undefined;
/** `game`: the match that waits, or undefined when the connection stands. */
export function offline(game: HTMLElement | undefined, words = ''): void {
  if (shown?.game === game) return; shown?.go(); shown = undefined; if (!game) return;
  const note = document.createElement('p'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!, said = document.createElement('span'), paper = new Image(); note.className = 'after-offline'; note.setAttribute('role', 'status'); canvas.width = 280; canvas.height = 66; canvas.ariaHidden = 'true'; note.append(canvas, said); document.body.append(note);
  let at = 0, asked = 0, last = 0, goal = 1; const all = FALL.length + ROLLS.length - 1;
  const draw = () => {
    const night = Math.min(at, FALL.length - 1), roll = at - FALL.length; dusk(FALL[night] / 158); game.toggleAttribute('data-offline', at > 0); pen.clearRect(0, 0, 280, 66); if (roll < 0) return;
    const gap = ROLLS[roll]; for (const [x, from, wide] of [[OPEN - gap, 0, ROLL], [OPEN - gap + ROLL, ROLL + OPEN - gap, 2 * gap], [OPEN + gap + ROLL, 280 - ROLL, ROLL]] as const) if (wide) pen.drawImage(paper, from, 0, wide, 63, x, 3, wide, 63);
    // One solid shade below, and the paper on it.
    pen.globalCompositeOperation = 'source-in'; pen.fillStyle = '#140c1a'; pen.fillRect(0, 0, 280, 66); pen.globalCompositeOperation = 'source-over';
    for (const [x, from, wide] of [[OPEN - gap, 0, ROLL], [OPEN - gap + ROLL, ROLL + OPEN - gap, 2 * gap], [OPEN + gap + ROLL, 280 - ROLL, ROLL]] as const) if (wide) pen.drawImage(paper, from, 0, wide, 63, x, 0, wide, 63);
    if (gap >= 90) write(pen, words, { size: 20, tone: gap === 90 ? '#ab8260' : gap === 97 ? '#623c36' : '#2b1825', x: 391 - AT[0], y: 116 - AT[1] });
  };
  const step = (now: number) => {
    if (!game.isConnected) { note.remove(); return; }
    const by = reducedMotion() ? all : Math.max(1, Math.floor((now - last) * .06)); if (now - last < 16 && !reducedMotion()) { asked = requestAnimationFrame(step); return; } last = now; at = Math.max(0, Math.min(all, at + goal * by)); draw();
    if (goal > 0 ? at < all : at > 0) asked = requestAnimationFrame(step); else if (goal < 0) note.remove();
  };
  paper.src = PAPER; void Promise.all([ready(), paper.decode()]).then(() => { if (goal > 0) { said.textContent = words; last = performance.now(); asked = requestAnimationFrame(step); } }, () => { note.dataset.plain = ''; said.textContent = words; });
  shown = { game, go() { goal = -1; said.textContent = ''; cancelAnimationFrame(asked); last = performance.now(); if (at) asked = requestAnimationFrame(step); else note.remove(); } };
}
