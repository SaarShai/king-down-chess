import './cloth.css';
import { fit, widthOf, write, type Tone } from '../page/letters';
import { picture } from '../../../render/lands/sword';
import { reducedMotion } from '../fx';
import { PHONE_WINDOW, phoneFits } from '../hall/asked';


const FOLDER = '/ui/lands/sword/cloth/';
/** Where the picture of each cloth lies on the page. */
const AT = { menu: [80, 0, 844], ask: [84, 0, 588] } as const, PHONE_AT = { menu: [0, 0, 1080], ask: [0, 0, 889] } as const;
type Cloth = keyof typeof AT;
type Box = readonly [x: number, y: number, w: number, h: number];
/** The phone: where a dialog lies over its cloth, the place of each button, and the middle line of each word. All in dots of the page. */
const PHONE = {
  menu: [97, 230, 390, 832], shut: [394, 276, 70, 70], rows: [[132, 358, 320, 70], [132, 431, 320, 70], [132, 504, 320, 70]], turns: [[132, 594, 320, 70], [132, 666, 320, 70], [132, 738, 320, 70]], more: [132, 817, 320, 70], last: [132, 930, 320, 70],
  ask: [97, 590, 390, 290], stay: [128, 744, 162, 88], go: [296, 744, 162, 88],
} as const;
const SILVER: Tone = 'cream', ROW_Y = [393, 466, 539] as const, TURN_Y = [629, 701, 773] as const;
/** The buttons of the window have their places in cloth.css. */
function lie(element: HTMLElement, box: Box, parts: readonly (readonly [HTMLElement, Box])[]): void {
  const put = (part: HTMLElement, [x, y, w, h]: Box, from = [0, 0]) => Object.assign(part.style, { left: `${x - from[0]}px`, top: `${y - from[1]}px`, width: `${w}px`, height: `${h}px` });
  element.dataset.phone = ''; put(element, box); for (const [part, at] of parts) put(part, at, [box[0], box[1]]);
}
/** A phone that turns on its side has no cloth: the question or the menu goes, and nothing is chosen. */
function whileItFits(element: HTMLElement, leave: () => void): void {
  const fits = matchMedia(PHONE_WINDOW), gone = () => { if (!fits.matches) leave(); }; fits.addEventListener('change', gone); element.addEventListener('close', () => fits.removeEventListener('change', gone), { once: true });
}
const EDGE = '#060911';
const TONES = { title: '#f6faff', row: '#deeaf8', off: '#58607a', small: '#a6bad6', red: '#e87268' } as const satisfies Record<string, Tone>;
/** The way of the cloth down from above the page, in parts of its height, one step for each sixtieth of a second. It goes up in half of them. */
const FALL = [1, .8, .62, .46, .33, .22, .14, .08, .04, .015, 0], RISE = [0, .04, .14, .33, .62, 1];

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => { const made = document.createElement(tag); made.className = css; if (words) made.textContent = words; return made; };
const key = (css: string, words: string, press: () => void) => { const made = node('button', css, words); made.type = 'button'; made.addEventListener('click', () => { if (made.ariaDisabled !== 'true') press(); }); return made; };

/** The dark over the match, and the cloths that hang before it. The newest cloth rules the dark: when a question follows the menu, the match stays dark between them. */
let stage: { element: HTMLElement; dark: HTMLCanvasElement; seen: number; ruler?: object } | undefined;
function night(kind: Cloth, phone: boolean) {
  if (!stage) { const element = node('div', 'after-cloth-stage'), dark = node('canvas', 'after-cloth-dark'); element.ariaHidden = 'true'; element.toggleAttribute('data-phone', phone); dark.width = 1; dark.height = phone ? 1266 : 937; dark.style.opacity = '0'; element.append(dark); /* over a painted page, which lies above the whole document */ (document.querySelector('dialog.look-page[open]') ?? document.body).append(element); stage = { element, dark, seen: 0 }; }
  // Below the menu the sky is darker still, so that the chains do not hang through the name of the rival.
  const pen = stage.dark.getContext('2d')!, menu = kind === 'menu'; stage.element.dataset.cloth = kind; pen.clearRect(0, 0, 1, 1266); pen.fillStyle = menu ? 'rgb(8 12 24 / 36%)' : 'rgb(16 22 41 / 35%)'; if (!menu || !phone) pen.fillRect(0, 0, 1, 1266); // the menu of the phone has no veil
  // Set here, because the pixel look takes the filters of the old look (its blur) away from every part. This one only darkens, dot for dot.
  stage.dark.style.setProperty('backdrop-filter', menu ? phone ? 'saturate(.62) brightness(.33)' : 'saturate(.5) brightness(.38)' : 'saturate(.53) brightness(.4)', 'important');
  if (menu && !phone) for (let y = 0; y < 150; y++) { pen.fillStyle = `rgb(6 9 17 / ${.58 * (1 - y / 150)})`; pen.fillRect(0, y, 1, 1); }
  return stage;
}
type Get = (name: string) => HTMLImageElement | undefined;
const folderOf = (phone: boolean) => phone ? `${FOLDER}phone/` : FOLDER;
function hang(kind: Cloth, paint: (pen: CanvasRenderingContext2D, get: Get) => void) {
  const phone = phoneFits(), own = night(kind, phone), canvas = node('canvas', ''), pen = canvas.getContext('2d')!, me = {}, [x, y, tall] = (phone ? PHONE_AT : AT)[kind], folder = folderOf(phone); canvas.width = phone ? 585 : 718; canvas.height = phone ? 1266 : 937; own.element.append(canvas); own.ruler = me;
  let at = 0, asked = 0, left = false; const get: Get = name => picture(`${folder}${name}.webp`, draw);
  function draw(): void { asked = 0; pen.clearRect(0, 0, canvas.width, canvas.height); const cloth = get(kind); if (!cloth) return; pen.drawImage(cloth, x, y); paint(pen, get); }
  /** One step for each sixtieth of a second, by the clock: a slow screen leaves steps out. `light` tells how dark it is after a step. */
  const film = (steps: readonly number[], light: (n: number) => number, end?: () => void) => {
    cancelAnimationFrame(at); const began = performance.now(), last = steps.length - 1;
    const step = () => {
      const n = reducedMotion() ? last : Math.min(last, Math.floor((performance.now() - began) * .06)); canvas.style.transform = `translateY(${-Math.round(steps[n] * tall)}px)`;
      if (own.ruler === me) { own.seen = light(n); own.dark.style.opacity = String(own.seen); }
      if (n < last) at = requestAnimationFrame(step); else end?.();
    };
    step();
  };
  const from = own.seen; draw(); film(FALL, n => Math.max(from, Math.min(1, (n + 1) / 4)));
  return {
    draw: () => { asked ||= requestAnimationFrame(draw); },
    leave() {
      if (left) return; left = true; cancelAnimationFrame(asked);
      film(RISE, n => Math.min(1, (RISE.length - 1 - n) / 3), () => { canvas.remove(); if (own.ruler === me) { own.element.remove(); stage = undefined; } });
    },
  };
}
/** Asks for the pictures early: the first press on Menu finds them. */
export function readyCloth(): void { const phone = phoneFits(); for (const name of ['menu', 'ask', phone ? 'signs' : 'switch']) picture(`${folderOf(phone)}${name}.webp`, () => {}); }

export interface Row { text: string; /** Missing: it cannot be chosen now, and is grey. */ press?(): void }
export interface Switch { text: string; on: boolean; set(on: boolean): void }
export interface ClothMenu { title: string; close: string; shut(): void; rows: readonly Row[]; switches: readonly Switch[]; more: Row; last?: Row }
export function clothMenu(host: ClothMenu): { element: HTMLDialogElement; open(): void; show(next: Pick<ClothMenu, 'rows' | 'last'>): void } {
  const element = node('dialog', 'after-cloth after-cloth-menu game-menu-dialog'), title = node('h3', 'after-cloth-title', host.title); title.id = 'after-cloth-title'; title.tabIndex = -1; element.setAttribute('aria-labelledby', title.id);
  const shut = key('after-cloth-shut', '', host.shut); shut.setAttribute('aria-label', host.close);
  let { rows, last } = host, pressed = '', cloth: ReturnType<typeof hang> | undefined;
  const states = host.switches.map(({ on }) => on), phone = phoneFits();
  const row = (n: number) => { const made = key('after-cloth-row', '', () => (n === 9 ? last : rows[n])?.press?.()); made.dataset.row = String(n); return made; };
  const places = rows.map((_, n) => row(n)), end = row(9), more = key('after-cloth-row', host.more.text, () => host.more.press?.()); more.dataset.row = '6';
  const turns = host.switches.map((one, n) => { const made = key('after-cloth-row', one.text, () => { states[n] = !states[n]; one.set(states[n]); say(); }); made.dataset.row = String(3 + n); made.setAttribute('role', 'switch'); return made; });
  function say(): void {
    for (const [n, made] of [...places.entries(), [9, end] as const]) { const own = n === 9 ? last : rows[n]; made.hidden = !own; made.textContent = own?.text ?? ''; made.ariaDisabled = own && !own.press ? 'true' : null; }
    turns.forEach((made, n) => made.setAttribute('aria-checked', String(states[n]))); cloth?.draw();
  }
  element.append(title, shut, ...places, ...turns, more, end);
  if (phone) { lie(element, PHONE.menu, [[shut, PHONE.shut], ...places.map((made, n) => [made, PHONE.rows[n]] as const), ...turns.map((made, n) => [made, PHONE.turns[n]] as const), [more, PHONE.more], [end, PHONE.last]]); whileItFits(element, host.shut); }
  const dip = (id: string) => () => { if (pressed !== id) { pressed = id; cloth?.draw(); } };
  for (const made of [...places, ...turns, more, end]) { made.addEventListener('pointerdown', dip(made.dataset.row!)); for (const type of ['pointerup', 'pointercancel', 'pointerleave']) made.addEventListener(type, dip('')); }
  const phoneWords = (pen: CanvasRenderingContext2D, get: Get) => {
    const signs = get('signs'), dip = (n: number) => pressed === String(n) ? 2 : 0, set = (text: string, y: number, n: number, tone: Tone, size = 26, x = 141, room = 280) => { const made = fit(text, size, room); write(pen, made.lines, { size: made.size, tone, edge: tone === TONES.off ? EDGE : '#0d0918', x, y: y + dip(n), anchor: x === 141 ? 0 : .5 }); };
    const arrow = (y: number, n: number) => { if (signs) pen.drawImage(signs, 134, 0, 24, 28, 424, y - 12 + dip(n), 24, 28); };
    set(host.title, 311, -1, SILVER, 36); rows.forEach(({ text, press }, n) => { set(text, ROW_Y[n], n, press ? SILVER : TONES.off); if (press) arrow(ROW_Y[n], n); });
    host.switches.forEach(({ text }, n) => { set(text, TURN_Y[n], 3 + n, SILVER, 26, 141, 220); if (signs) pen.drawImage(signs, states[n] ? 0 : 67, 0, 67, 31, 379, TURN_Y[n] - 15, 67, 31); });
    set(host.more.text, 852, 6, 'mist'); arrow(852, 6); if (last) set(last.text, 965, 9, ['#ffbe9d', '#ff715c'], 30, 292);
  };
  const words = phone ? phoneWords : (pen: CanvasRenderingContext2D, get: Get) => {
    const set = (text: string, y: number, n: number, tone: Tone, size: number, x = 198, anchor: 0 | .5 = 0, face: 'bold' | 'regular' = 'bold', room = 230) => { const made = fit(text, size, room, 1, face); write(pen, made.lines, { size: made.size, face, tone, edge: EDGE, x, y: y + (pressed === String(n) ? 2 : 0), anchor }); };
    set(host.title, 179, -1, TONES.title, 30);
    rows.forEach(({ text, press }, n) => set(text, [257, 311, 364][n], n, press ? TONES.row : TONES.off, 20));
    const bolt = get('switch'); host.switches.forEach(({ text }, n) => { set(text, 449 + 56 * n, 3 + n, TONES.row, 20); if (bolt) pen.drawImage(bolt, states[n] ? 0 : 67, 0, 67, 31, 455, 433 + 56 * n, 67, 31); });
    set(host.more.text, 615, 6, TONES.small, 18, 198, 0, 'regular'); if (last) set(last.text, 717, 9, TONES.red, 22, 359, .5);
  };
  say(); element.addEventListener('close', () => cloth?.leave(), { once: true });
  return { element, open() { cloth = hang('menu', words); }, show(next) { rows = next.rows; last = next.last; say(); } };
}

/** One question with two answers. The first one keeps the match, and Escape and a press beside the cloth mean the same. It has the form of the sheet of today (ui/kit.js, confirmDialog), so the game treats both alike. */
export function clothQuestion(host: { title: string; say?: string; stay: string; go: string; red?: boolean; onGo(): void }): { element: HTMLDialogElement; open(source: HTMLElement): void } {
  const element = node('dialog', 'after-cloth after-cloth-ask'), title = node('h2', 'after-cloth-title', host.title), say = node('p', 'after-cloth-say', host.say); title.id = 'after-ask-title'; say.id = 'after-ask-say';
  element.setAttribute('aria-labelledby', title.id); if (host.say) element.setAttribute('aria-describedby', say.id);
  let from: HTMLElement | undefined, cloth: ReturnType<typeof hang> | undefined, pressed = '';
  const close = (value: string) => { element.dispatchEvent(new CustomEvent('kd-before-close', { bubbles: true, detail: {} })); element.close(value); };
  const phone = phoneFits(), stay = key('after-cloth-stay', host.stay, () => close('cancel')), go = key('after-cloth-go', host.go, () => close('confirm')); element.append(title, ...host.say ? [say] : [], stay, go);
  for (const [name, made] of [['stay', stay], ['go', go]] as const) { made.addEventListener('pointerdown', () => { pressed = name; cloth?.draw(); }); for (const type of ['pointerup', 'pointercancel', 'pointerleave']) made.addEventListener(type, () => { pressed = ''; cloth?.draw(); }); }
  if (phone) { lie(element, PHONE.ask, [[title, [128, 672, 330, 50]], [stay, PHONE.stay], [go, PHONE.go]]); whileItFits(element, () => { if (element.open) close('cancel'); }); }
  element.setAttribute('closedby', 'any'); element.addEventListener('cancel', () => element.dispatchEvent(new CustomEvent('kd-before-close', { bubbles: true, detail: {} })));
  element.addEventListener('close', () => { cloth?.leave(); from?.focus({ preventScroll: true }); if (element.returnValue === 'confirm') host.onGo(); });
  return { element, open(source) {
    from = source; element.returnValue = ''; element.showModal(); stay.focus();
    cloth = hang('ask', phone ? pen => {
      const head = fit(host.title, 32, 330), size = Math.min(...[host.stay, host.go].map(text => fit(text, 28, 152).size)); write(pen, head.lines, { size: head.size, tone: SILVER, x: 292, y: 696 });
      write(pen, host.stay, { size, tone: 'sun', x: widthOf(host.stay, size) > 120 ? 205 : 210, y: 788 + (pressed === 'stay' ? 2 : 0) }); write(pen, host.go, { size, tone: host.red ? ['#ffbe9d', '#ff715c'] : SILVER, edge: '#0d0918', x: 374, y: 788 + (pressed === 'go' ? 2 : 0) });
    } : pen => {
      const head = fit(host.title, 32, 330), size = Math.min(...[host.stay, host.go].map(text => fit(text, 28, 150).size)); write(pen, head.lines, { size: head.size, tone: ['#fff7e0', '#d5c2b8'], edge: '#110c18', x: 359, y: 410 });
      write(pen, host.stay, { size, tone: ['#ffefbe', '#ffc348'], edge: '#110c18', x: 278, y: 496 + (pressed === 'stay' ? 2 : 0) }); write(pen, host.go, { size, tone: host.red ? TONES.red : ['#fff7e0', '#d5c2b8'], edge: '#110c18', x: 440, y: 496 + (pressed === 'go' ? 2 : 0) });
    });
  } };
}
