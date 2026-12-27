import './hall.css';
import { drawings } from './drawings';
import { reducedMotion } from '../fx';
import { around as soften } from '../page/around';
import { covers, fit, inscribe, isReady, ready, write } from '../page/letters';
import { AIR as BREATH, breath, FRAME_MS, ROUND, type Breathing } from './breath';
import { homeNow, phoneHall, type HomeName } from './asked';
import { FOLDER, HALL, PHONE_TALL, PHONE_LINEUP, PHONE_WIDE, phoneHome, PLACES, TALL, WIDE, type Home, type Key, type Say } from './homes';

/** HOME AS A PLACE: the hall that Saar approved on 26 December, or one of six other places (homes.ts); asked.ts draws one for each opening of the game. Every stone in it is a button of the plain Home, which goes there and keeps its own work, its name for a screen reader and its place in the order of Tab.
 * hall.css hides the rest of the plain Home; it stands behind the hall and comes out when a player presses the second stone (home.ts).
 * All places are in dots of the picture. One dot is one CSS pixel in this window. */
const HALL_SHEET = 1609, THE_HALL: Home = { folder: FOLDER, stones: HALL, sheet: HALL_SHEET, low: 0 };
const homeOf = (name: HomeName): Home => name === 'hall' ? THE_HALL : PLACES[name];
/** Your lineup stands before the castle (lineup.ts). */
let lined = false;
const here = () => phoneHall() ? lined ? PHONE_LINEUP : phoneHome(homeNow()) : homeOf(homeNow());
/** The hall itself has its own sheet of words and its air; on a phone it is made like the other places. */
const theHall = () => homeNow() === 'hall' && !phoneHall();
let asked: HTMLImageElement[] | undefined, askedFor = '';
/** The pressed stones and the empty places, asked for early: a first press must not wait for its picture. */
const bring = () => { const { folder } = here(); if (folder !== askedFor) { asked = undefined; askedFor = folder; } return asked ??= (theHall() ? ['hall', 'words', 'down', 'bare'] : ['hall', 'words', 'down']).map(name => { const image = new Image(); image.src = `${folder}${name}.webp`; return image; }); };

/** The words that change in the hall, in the letters of its approved picture (words.webp): their places in it. PLAY, Friend, Daily and Learn never change and are a part of the hall.
 * CONTINUE lies there on its place in the window, so the first paint shows the file as it is (opening.css). It covers PLAY with the face of its stone, and a second one is for the pressed stone. */
export const LINES = ['vs Shadow King', 'vs Spirit King', 'vs Flame King', 'vs Frost King', 'vs Sky King', 'vs Earth King', 'New match', 'Your games'] as const;
const lower = TALL + LINES.length * HALL.line.at[3];
type Drawn = Readonly<Record<string, { at: readonly [x: number, y: number]; down?: readonly [x: number, y: number] }>>;
export const WORDS: Drawn = {
  CONTINUE: { at: [HALL.play.at[0], HALL.play.at[1]], down: [0, lower] },
  'Sign in': { at: [460, TALL] },
  ...Object.fromEntries(LINES.map((name, n) => [name, { at: [0, TALL + n * HALL.line.at[3]] as const }])),
};
/** The two words that the picture of another place has. */
export const wordsAt = ({ stones: { play: { at: [x, y] } }, low, tall = 0 }: Home): Drawn => ({ CONTINUE: { at: [x, y], down: [x, (tall || TALL) + y - low] }, ...tall ? {} : { 'Sign in': { at: [0, TALL + 96] as const } } });
function drawn(text: string): HTMLElement | undefined {
  const word = (theHall() ? WORDS : wordsAt(here()))[text]; if (!word) return;
  const span = document.createElement('span'); span.className = 'hall-word'; span.ariaHidden = 'true';
  const from = (at: readonly [number, number]) => `${-at[0]}px ${-at[1]}px`; span.style.setProperty('--at', from(word.at)); if (word.down) { span.dataset.down = ''; span.style.setProperty('--down', from(word.down)); }
  return span;
}
/** Any other word of the second stone, in the letters of the game: in the hall the name of a friend who invites, in the other places every word. In the hall ` >` stands after it, and a screen reader does not hear it.
 * A name with a sign that is not cut (a letter of another alphabet) comes from the font of the device, set dot by dot in the same colour. */
const HALL_SAY: Say = { size: 24, tone: ['#fdf7de', '#c6bfc1'], edge: '#0a1022' };
const FACE = '"STIX Two Text", Charter, "Iowan Old Style", Georgia, "Times New Roman", serif', FAINT = 120;
function carve(text: string, key: Key): HTMLElement {
  const { stones, say } = here(), { at: [, top, w, h], word } = stones[key].word ? stones[key] : stones.line, { y, room, high: tallest } = word!, said = say && !(say.more && key === 'line') ? text : `${text} >`, { size, tone, edge, under } = say ?? HALL_SAY;
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!; canvas.width = w; canvas.height = h; canvas.className = 'hall-word'; canvas.ariaHidden = 'true';
  const cut = () => {
    if (!covers(said)) { plain(); return; }
    const made = fit(said, Math.min(size, tallest), room), at = { size: made.size, x: Math.floor(w / 2), y: y - top };
    if (under) write(pen, said, { ...at, y: at.y + 1, tone: under }); write(pen, said, { ...at, tone, edge: edge ?? false });
  };
  const plain = () => {
    let high = Math.round(size * .92); const set = () => { pen.font = `bold ${high}px ${FACE}`; return pen.measureText(said).width; }; while (set() > room && high > 18) high--;
    const long = set(), foot = Math.round(y - top + pen.measureText('H').actualBoundingBoxAscent / 2), [upper, body] = typeof tone === 'string' ? [tone, tone] : tone;
    pen.textBaseline = 'alphabetic'; pen.fillText(said, Math.round((w - long) / 2), foot);
    const { data } = pen.getImageData(0, 0, w, h), on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > FAINT;
    pen.clearRect(0, 0, w, h); const each = (draw: (x: number, y: number) => void) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) draw(x, y); };
    pen.fillStyle = under ?? edge ?? '#0a1022'; each((x, y) => pen.fillRect(x, y + 1, under ? 1 : 2, under ? 1 : 2)); each((x, y) => { pen.fillStyle = y < foot - high * .2 ? upper : body; pen.fillRect(x, y, 1, 1); });
  };
  if (isReady()) cut(); else void ready().then(cut, plain);
  return canvas;
}
/** Puts a button of Home on its stone. `text` is its word where the picture has none. */
export function place(button: HTMLElement, key: Key, text = ''): void {
  const [x, y, w, h] = here().stones[key].at;
  button.dataset.stone = key;
  for (const [name, value] of Object.entries({ x, y, w, h })) button.style.setProperty(`--${name}`, `${value}px`);
  button.querySelector(':scope > .hall-word')?.remove();
  if (text) button.append(drawn(text) ?? carve(text, key));
}

/** The picture moves as in its approved film (breath.ts), under the stones and their words. The film goes by the time of day: it never starts again when Home comes back. */
function breathe(home: HTMLElement, name: Breathing): void {
  const [painting, air] = lined ? ['lineup', 'air-lineup'] : ['hall', 'air'], of = name + painting, old = home.querySelector<HTMLElement>(':scope > .hall-breath'); if (old?.dataset.of === of && !reducedMotion()) return; old?.remove();
  if (reducedMotion()) return;
  const canvas = document.createElement('canvas'), pen = canvas.getContext?.('2d', { willReadFrequently: true }); if (!pen) return;
  const [picture, map] = [painting, air].map(file => { const image = new Image(); image.src = `${here().folder}${file}.webp`; return image; }); canvas.className = 'hall-breath'; canvas.ariaHidden = 'true'; canvas.dataset.of = of; canvas.width = WIDE; canvas.height = TALL; home.prepend(canvas);
  const dots = (image: HTMLImageElement) => { pen.clearRect(0, 0, WIDE, TALL); pen.drawImage(image, 0, 0); return pen.getImageData(0, 0, WIDE, TALL).data; };
  void Promise.all([picture.decode(), map.decode()]).then(() => {
    if (!canvas.isConnected || reducedMotion()) { canvas.remove(); return; }
    const still = new Uint32Array(dots(picture).buffer), move = breath(name, still, dots(map)), sheet = pen.createImageData(WIDE, TALL), out = new Uint32Array(sheet.data.buffer);
    const draw = () => { move(out, Math.floor(Date.now() / FRAME_MS) % ROUND); pen.putImageData(sheet, 0, 0); };
    draw();
    const timer = setInterval(() => {
      if (!canvas.isConnected || reducedMotion()) { clearInterval(timer); canvas.remove(); }
      else if (!document.hidden && canvas.checkVisibility?.() !== false) draw();
    }, FRAME_MS);
  }).catch(() => canvas.remove());
}

/** Calls once when the painting of this Home cannot come (home.ts brings the plain Home). */
export function hallMissing(then: () => void): void {
  const [painting] = bring(); if (painting.complete && !painting.naturalWidth && painting.src) queueMicrotask(then); else painting.addEventListener('error', then, { once: true });
}

/** Keep the request and its existing actions together above Play. It has no claim on the second stone. */
export function showRequest(home: HTMLElement, row: HTMLElement) {
  const label = row.querySelector('strong')!, actions = row.querySelector<HTMLElement>('.home-invite-actions')!;
  const words = label.textContent ?? '';
  row.className = 'hall-request'; actions.className = '';
  row.style.top = here().stones.play.at[1] - (phoneHall() ? 147 : 114) + 'px';
  row.replaceChildren(label, actions); home.append(row);
  void ready().then(() => {
    if (!row.isConnected) return;
    inscribe(label, words, { size: fit(words, 24, 480).size, tone: '#fff8e6' });
    const [yes, later] = actions.querySelectorAll('button');
    inscribe(yes, yes.textContent ?? '', { size: 22, tone: '#ffdb81' });
    inscribe(later, later.textContent ?? '', { size: 22, tone: '#ccd7f4' });
  }).catch(() => {});
}

/** The keys of the hall for this state of Home. `main` is Play, or the match that waits; `line` is the second stone, and without it the step is bare. */
export function layHall(home: HTMLElement, { main, mainWord, line, lineWord, level = '', lineup = false }: { main: HTMLElement; mainWord: string; line: HTMLElement | null; lineWord: string; /** The level of the next match: the other six places name it after the King. */ level?: string; /** Your lineup will stand before the castle. */ lineup?: boolean }): void {
  lined = lineup; bring(); const name = homeNow(), phone = phoneHall(), { folder, sheet } = here(); home.dataset.hall = phone ? `phone-${name}` : name; home.toggleAttribute('data-phone', phone); home.toggleAttribute('data-bare-step', !line);
  if (phone) { home.style.setProperty('--wide', `${PHONE_WIDE}px`); home.style.setProperty('--tall', `${PHONE_TALL}px`); }
  else { home.style.removeProperty('--wide'); home.style.removeProperty('--tall'); }
  for (const [part, value] of Object.entries({ '--place': `url('${folder}hall.webp')`, '--place-words': `url('${folder}words.webp')`, '--place-low': `url('${folder}down.webp')`, '--sheet': `${sheet}px` })) home.style.setProperty(part, value);
  if (!home.querySelector(':scope > .hall-around')) { const around = document.createElement('i'); around.className = 'hall-around'; around.ariaHidden = 'true'; home.append(around); }
  const [painting] = bring(); if (!theHall()) void painting.decode?.().then(() => { home.style.setProperty('--around', soften(painting)); home.dataset.soft = ''; }, () => {});
  const word = mainWord.toUpperCase(); place(main, 'play', word === 'PLAY' ? '' : word); if (line) place(line, 'line', name !== 'hall' && level && (!phone || lined) ? `${lineWord}, ${level}` : lineWord);
  for (const [key, find, word] of [['friend', '.home-friend', ''], ['daily', '.home-daily-btn', ''], ['learn', '.home-learn', ''], ['sign', '.home-signin', 'Sign in'], ['gear', '.home-settings-btn', '']] as const) {
    const button = home.querySelector<HTMLElement>(find); if (button) place(button, key, word);
  }
  if (name === 'hall' || name === 'a') {
    void paintedAir(home, name, phone);
    return;
  }
  if (!phone && name in BREATH) breathe(home, name as Breathing); else home.querySelector(':scope > .hall-breath')?.remove();
}

const DUST = 13;
/** The ray without the Pawn, the King and the stones that fly: only here a dot of light or dust may stand. */
const RAY: readonly (readonly [number, number])[] = [[503, 196], [519, 200], [519, 236], [478, 330], [473, 396], [432, 440], [412, 430], [392, 372], [380, 366], [352, 384], [336, 372], [420, 286]];
export function inRay(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = RAY.length - 1; i < RAY.length; j = i++) { const [a, b] = RAY[i], [c, d] = RAY[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) inside = !inside; }
  return inside;
}
const chance = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** Where a grain is after so many beats: it sinks along the ray, one dot at a time, and starts again above. Undefined while it is out of the light. */
export function grain(i: number, beat: number): readonly [x: number, y: number] | undefined {
  const slow = 5 + Math.floor(chance(i) * 6), long = 150 + Math.floor(chance(i + 40) * 90), step = Math.floor(beat / slow) + Math.floor(chance(i + 80) * long), way = step % long, turn = Math.floor(step / long);
  const x = Math.floor(420 + chance(i * 7 + turn * 13 + 3) * 98 - way * .52 + Math.sin(way / 17 + i) * 3), y = Math.floor(205 + chance(i * 11 + turn * 5 + 9) * 90 + way);
  return way > 1 && way < long - 1 && inRay(x, y) ? [x, y] : undefined; // dark at its end, so it never jumps through the light
}
/** The eclipse and the dust of the fallen King's hall, ten drawings a second.
 * Where the gold reaches the floor, a few bright grains fall through the ray. */
async function paintedAir(home: HTMLElement, name: 'a' | 'hall', phone: boolean): Promise<void> {
  const old = home.querySelector<HTMLElement>(':scope > .hall-breath');
  const scene = phone ? `phone-${name}` : name;
  if (old?.dataset.of === scene && !reducedMotion()) return;
  old?.remove();
  if (reducedMotion()) return;
  const hall = name === 'hall', canvas = document.createElement('canvas');
  const [left, top, wide, tall] = phone
    ? hall ? [245, 410, 180, 240] : [0, 346, 585, 354]
    : hall ? [255, 160, 290, 400] : [0, 206, 718, 383];
  canvas.className = 'hall-breath';
  canvas.ariaHidden = 'true';
  canvas.dataset.of = scene;
  canvas.width = wide; canvas.height = tall;
  Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${wide}px`, height: `${tall}px` });
  home.prepend(canvas);
  try {
    const paint = await drawings(canvas, here().folder + (hall ? 'dust' : 'cloud'), 100, true);
    const pen = canvas.getContext('2d')!;
    const draw = () => {
      const beat = Math.floor(Date.now() / FRAME_MS);
      paint(beat % 100);
      if (!hall) return;
      pen.fillStyle = '#fff6c5';
      for (let i = 0; i < DUST; i++) {
        const at = grain(i, beat);
        if (!at) continue;
        const x = phone ? Math.round((at[0] - 518) / 1.18) + 415 : at[0];
        const y = phone ? Math.round((at[1] - 196) / 1.045) + 410 : at[1];
        pen.fillRect(x - left, y - top, 1, 1);
      }
    };
    draw();
    const timer = setInterval(() => {
      if (!canvas.isConnected || reducedMotion()) { clearInterval(timer); canvas.remove(); }
      else if (!document.hidden && canvas.checkVisibility?.() !== false) draw();
    }, FRAME_MS);
  } catch { canvas.remove(); }
}
