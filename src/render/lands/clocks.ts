import { write } from './imprint';
import { clearLayer, inkBox, placeLayer, type SwordGrid } from './sword-grid';
import { clockTimes, type ClockTimes } from '../../interface/play/clock-times';
import { drop, fit, isReady, ready, widthOf, wrap, type Look } from '../../interface/play/page/letters';
import { text } from '../../interface/play/texts';

/** THE CLOCKS ON THE SCROLL (26 December): over Look back and the last two moves stands the time of your turn, the time of the match, or both. A pocket watch hangs at the upper corner for each.
 * From ten seconds on the words are red, a small gold flag stands on the watch, and ten marks go away one by one. At zero the flag falls and "Time is up" stands there for a second.
 * The dials and the flag are pictures without a word (`watch-large`, `flag`); the hands, the marks and the letters are set here, in dots.
 * While the Bot thinks, the first watch counts the seconds of his turn beside the name of his King, as in the approved picture. It only shows them: his turn has no end on the clock, and your time rests. */
const HALF = 268, ABOVE = 52, BELOW = 40, R = 30, FLAG = 52, WAVES = 32, FALLS = 14, LOW = 10_000, FRAME = 1000 / 30;
/** How long the words stay after the last second, as in the film. */
const STAYS = 1000;
type Pen = CanvasRenderingContext2D;
type Get = (name: string, then: () => void) => HTMLImageElement | undefined;

const lerp = (at: number, xs: readonly number[], ys: readonly number[]) => { for (let i = 1; i < xs.length; i++) if (at <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * Math.max(0, at - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys.at(-1)!; };
const paint = (g: Pen, ink: string, x: number, y: number, w = 1, h = 1) => { g.fillStyle = ink; inkBox(g, x, y, w, h); };
const disc = (g: Pen, x: number, y: number, r: number, ink: string) => { for (let v = -r; v <= r; v++) { const w = Math.floor(Math.sqrt(r * r + r * .8 - v * v)); paint(g, ink, x - w, y + v, 2 * w + 1); } };

/** A hand of the watch, cut at the middle of each dot. The long one of a running clock draws a short gold light behind it. */
export function hand(g: Pen, cx: number, cy: number, angle: number, long: boolean, live: boolean, light: boolean): void {
  const l = long ? 17 : 12, s = Math.sin(angle), c = Math.cos(angle), on: [number, number, number, number, number][] = [], set = new Set<number>();
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const u = x * s - y * c, v = Math.abs(x * c + y * s); if (u < 0 || u > l + .38) continue;
    const shape = (long ? lerp(u, [0, l * .24, l * .68, l * .85, l], [2.07, 1.94, 1.22, 1.89, .58]) : lerp(u, [0, l * .37, l * .65, l * .85, l], [2.2, 1.86, 2.74, 1.86, .58])) * R / 32, w = Math.max(shape * 1.06, lerp(u, [0, l * .69, l * .87, l], [1.72, 1.64, 1.55, .83]));
    if (v <= w) { on.push([x, y, u, v, w]); set.add((y + R) * 100 + x + R); }
  }
  if (live && light) for (const [size, part, ink] of [[2, 1, '#ffc35e'], [1.2, .84, '#ff9b28'], [.84, .64, '#fff18f']] as const) for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const behind = ((angle - Math.atan2(x, -y)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) / (long ? .92 : .58); if (behind < part && Math.abs(Math.hypot(x, y) - l + 1) < size * (1 - behind / part) + .38) paint(g, ink, cx + x, cy + y);
  }
  if (live) for (const [x, y] of on) if (!set.has((y + 1 + R) * 100 + x + R) && Math.hypot(x, y + 1) < 17.85) paint(g, '#a1a4b7', cx + x, cy + y + 1);
  for (const [x, y, u, v, w] of on) {
    let ink = live ? '#090f2b' : '#101632';
    if (live) { if (v < w - .88 && u < l - 1.28) ink = long ? '#466084' : '#9d5724'; if (v < Math.min(w - 1.02, .58) && u > 2 && u < l - 1.82) ink = long ? '#b6d8f9' : '#ffd26b'; }
    else if (v < Math.max(w - .72, .65) && u < l - .8) ink = long ? '#e1ecf6' : '#ffd98a';
    paint(g, ink, cx + x, cy + y);
  }
}
const pin = (g: Pen, x: number, y: number, live: boolean) => {
  disc(g, x, y + 1, 4, live ? '#999bab' : '#141c32'); disc(g, x, y, 4, '#0b1029'); disc(g, x, y, 3, '#334164'); disc(g, x, y, 2, '#bc6924');
  paint(g, '#ffcf58', x - 1, y - 1, 3); paint(g, '#e6922f', x, y, 2); paint(g, '#fffde3', x, y - 1);
};
/** The knob of the watch, where it hangs. */
const knob = (g: Pen, x: number, y: number, live: boolean) => {
  const navy = '#0a0b20'; let at = y; paint(g, navy, x - 3, at - (live ? 6 : 2), 7, live ? 9 : 5); paint(g, '#7388ad', x - 1, at - (live ? 6 : 2), 3, live ? 7 : 3); paint(g, '#c7d3e8', x + 1, at - (live ? 6 : 2), 1, live ? 7 : 3); at -= live ? 6 : 2;
  paint(g, navy, x - 6, at - 3, 13, 5); paint(g, navy, x - 7, at - 2, 15, 3); paint(g, '#596689', x - 6, at - 1, 13); paint(g, '#aab9d6', x - 4, at - 1, 9); paint(g, '#b8c8e6', x - 5, at - 2, 11); paint(g, '#fffef8', x - 4, at - 2, 4);
};

interface Watch { /** The angles of the short and the long hand. */ short: number; long: number; live: boolean; light: boolean; /** The picture of the flag, when it stands on the watch. */ flag?: number }
function watch(g: Pen, x: number, y: number, { short, long, live, light, flag }: Watch, get: (name: string) => HTMLImageElement | undefined): void {
  if (flag === undefined) knob(g, x, y - R + 1, live);
  const dial = get('watch-large'), side = 2 * R + 1; if (dial) {
    g.save(); g.globalAlpha = .77; for (let v = -R; v <= R; v++) { const w = Math.floor(Math.sqrt((R + .1) ** 2 - v * v)); paint(g, '#130e1b', x - w, y + v + 3, 2 * w + 1); } g.restore();
    g.drawImage(dial, live ? 0 : side, 0, side, side, x - R, y - R, side, side);
  }
  hand(g, x, y, short, false, live, false); hand(g, x, y, long, true, live, light); pin(g, x, y, live);
  if (flag === undefined) return; const top = y - R - 10, cloth = get('flag');
  paint(g, '#0a0b20', x - 1, top + 1, 4, 13); paint(g, '#eaa241', x, top + 1, 2, 11); if (cloth) g.drawImage(cloth, flag * FLAG, 0, FLAG, FLAG, x - 18, top - 17, FLAG, FLAG);
}

/** Digits in columns of one width, so that a number never moves when it changes. Tells nothing; `anchor` is its middle. */
function number(g: Pen, said: string, x: number, line: number, size: number, tone: Look['tone']): void {
  const slot = Math.max(...'0123456789'.split('').map(digit => widthOf(digit, size, 'strong'))) + Math.max(1, Math.round(size * .04)), widths = [...said].map(c => c === ' ' ? Math.max(3, Math.round(size * .15)) : /\d/.test(c) ? slot : widthOf(c, size, 'strong') + Math.max(2, Math.round(size * .09)));
  let at = x - Math.floor(widths.reduce((sum, w) => sum + w, 0) / 2); [...said].forEach((c, i) => { if (c !== ' ') write(g, c, { face: 'strong', size, tone, x: at + Math.floor(widths[i] / 2), y: line - drop(size) }); at += widths[i]; });
}
const word = (g: Pen, said: string, x: number, line: number, tone: Look['tone'], size = 20) => write(g, said, { face: 'strong', size, tone, x, y: line - drop(size) });
/** "4:18". The last moment of a second still counts as that second. */
export const matchTime = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const turnTime = (ms: number) => `${Math.ceil(ms / 1000)} s`;

/** What the scroll shows of the clocks at one moment. */
export interface Face { times: ClockTimes; /** The Bot moves: the name of his King. `times.turn` is then what is left of a turn of the same length for him. */ foe?: string; /** Milliseconds since the last second of your turn went by. */ fell?: number; /** No hand moves between two seconds, and no cloth waves. */ calm: boolean }
/** Which picture of the flag stands on a watch with so much time: it waves faster than the hand, and falls after zero. */
export const flagOf = (ms: number, calm: boolean, fell?: number): number | undefined => fell !== undefined ? WAVES + (calm ? FALLS - 1 : Math.min(FALLS - 1, Math.floor(fell / FRAME))) : ms > LOW ? undefined : calm ? 8 : ((Math.round((.15 + 1.6 * (5000 - ms) / 5000) * WAVES) % WAVES) + WAVES) % WAVES;

/** Draws the row of the clocks with its middle at (x, y). One clock alone stands in the middle of the scroll, and its watch hangs where it hangs beside the other. */
export function drawClocks(g: Pen, x: number, y: number, { times, foe, fell, calm }: Face, get: (name: string) => HTMLImageElement | undefined): void {
  const { turn, match, period, running } = times, rests = foe !== undefined, line = y + 4, both = turn !== undefined && match !== undefined, tick = (ms: number) => calm ? Math.ceil(ms / 1000) : ms / 1000, round = 2 * Math.PI;
  const marks = (from: number, ms: number) => { for (let j = 0; j < 10; j++) {
    const at = from + j * 17, w = Math.round(14 * Math.max(0, Math.min(1, tick(ms) - j))); paint(g, '#dab586', at, y + 13, 14, 3); paint(g, '#fff1c4', at, y + 16, 14);
    if (w) { paint(g, '#671726', at, y + 12, w, 4); paint(g, '#bc412b', at, y + 13, w); paint(g, '#9e2f21', at, y + 14, w); }
  } };
  if (turn !== undefined) {
    const down = fell !== undefined, left = down ? 0 : turn, low = down || !rests && left <= LOW, tone = low ? 'red' : 'ink', dx = both ? 0 : 91, s = tick(left), said = down ? text.clockUp : foe ?? text.clockTurn;
    watch(g, x - 232, y, { short: -round * s * 1000 / period, long: -round * s / 5, live: !down, light: (running || rests) && !calm, flag: low ? flagOf(left, calm, fell) : undefined }, get);
    word(g, said, x - (foe && !down ? 134 : 128) + dx, line, tone, fit(said, 20, 116, 1, 'strong', 14).size); number(g, turnTime(left), x - 32 + dx, line, 30, tone);
    if (low && !down) marks(x - 175 + dx, left);
  }
  if (match !== undefined) {
    const low = match <= LOW, tone = low ? 'red' : 'ink', dx = both ? 0 : -107, s = tick(match);
    watch(g, x + 232, y, { short: -round * s / 300, long: -round * s / 60, live: match > 0 && fell === undefined, light: running && !calm, flag: low ? flagOf(match, calm, match > 0 ? undefined : 1000) : undefined }, get);
    word(g, text.clockMatch, x + 64 + dx, line, tone); number(g, matchTime(match), x + 148 + dx, line, 27, tone); if (low && match > 0) marks(x + 24 + dx, match);
  }
  if (both) paint(g, '#b9825c', x + 12, y - 13, 1, 27);
}

/** A watch of 29 dots for the short scroll beside a hand of cards. */
function smallWatch(g: Pen, x: number, y: number, short: number, long: number, live: boolean, get: (name: string) => HTMLImageElement | undefined): void {
  const dial = get('watch-small'); if (dial) g.drawImage(dial, live ? 0 : 29, 0, 29, 29, x - 14, y - 14, 29, 29);
  for (const [angle, l, ink] of [[short, 5, live ? '#9d5724' : '#ffd98a'], [long, 8, live ? '#090f2b' : '#e1ecf6']] as const) for (let u = 0; u <= l; u++) paint(g, ink, x + Math.round(Math.sin(angle) * u), y - Math.round(Math.cos(angle) * u), u < 3 ? 2 : 1, u < 3 ? 2 : 1);
  paint(g, '#ffcf58', x, y, 2, 2);
}
/** The same clocks on one low row, 276 dots wide, with its middle at (x, y): the short scroll has no room for the large watches. The ten marks lie on the line below them. */
export function drawSmallClocks(g: Pen, x: number, y: number, { times, foe, fell, calm }: Face, get: (name: string) => HTMLImageElement | undefined): void {
  const { turn, match, period } = times, rests = foe !== undefined, both = turn !== undefined && match !== undefined, line = y + 5, tick = (ms: number) => calm ? Math.ceil(ms / 1000) : ms / 1000, round = 2 * Math.PI, down = fell !== undefined;
  const big = both ? 16 : 17, lead = both ? 31 : 32;
  const one = (from: number, wide: number, said: string, time: string, low: boolean, left: number, hands: [number, number], live: boolean) => {
    // Budget the same digit slots as number(). The second watch must stay
    // clear of the seconds even at 15:00 or during a long rival name.
    const tone = low ? 'red' : 'ink', size = both ? 14 : 15;
    const digit = Math.max(...'0123456789'.split('').map(c => widthOf(c, big, 'strong') + 1));
    const seconds = time.endsWith('s');
    const places = Math.max(seconds ? 2 : 4, time.replace(/\D/g, '').length);
    const slot = digit * places + (seconds ? widthOf('s', big, 'strong') + 5 : widthOf(':', big, 'strong') + 2);
    const room = wide - lead - slot - 4;
    const rows = wrap(said, size, room, 'strong'), words = Math.max(...rows.map(row => widthOf(row, size, 'strong')));
    const at = from + ((room - words) >> 1);
    smallWatch(g, at + 14, y, ...hands, live, get);
    rows.forEach((row, i) => word(g, row, at + lead + (words >> 1), line + (2 * i - rows.length + 1) * 7, tone, size));
    number(g, time, at + lead + words + 4 + (slot >> 1), line, big, tone);
    if (low && left > 0) for (let j = 0; j < 10; j++) { const step = both ? 10 : 13, mark = at + lead + j * step, w = Math.round((step - 2) * Math.max(0, Math.min(1, tick(left) - j))); paint(g, '#dab586', mark, y + 14, step - 2, 2); if (w) { paint(g, '#bc412b', mark, y + 13, w, 2); paint(g, '#671726', mark, y + 15, w); } }
  };
  if (turn !== undefined) { const left = down ? 0 : turn, s = tick(left); one(both ? x - 140 : x - 138, both ? 142 : 276, down ? text.clockUp : foe ?? text.clockTurn, turnTime(left), down || !rests && left <= LOW, left, [-round * s * 1000 / period, -round * s / 5], !down); }
  if (match !== undefined) { const s = tick(match); one(both ? x + 8 : x - 138, both ? 130 : 276, text.clockMatch, matchTime(match), match <= LOW, match, [-round * s / 300, -round * s / 60], match > 0 && !down); }
}
/** What is left of a turn of `period` for the Bot, who began so long ago. He has no end on the clock, so a long thought keeps the last second. */
export const hisLeft = (period: number, gone: number): number => Math.max(1000, period - gone);

/** The clocks lie on their own small canvas before the scroll, so that a moving hand never draws the match again. */
export class Clocks {
  private readonly canvas = document.createElement('canvas');
  private frame = 0; private last = 0; private before?: number; private fell?: number; /** When the Bot began his turn. */ private his?: number; private at = ''; private small = false;
  constructor(private readonly game: HTMLElement, private readonly get: Get) { this.canvas.className = 'kd-sword kd-clocks'; this.canvas.ariaHidden = 'true'; this.canvas.width = 2 * HALF; this.canvas.height = ABOVE + BELOW; if (!isReady()) void ready().then(this.wake); }
  /** Hangs them with the middle of their row at (x, y), in dots of the drawing. */
  hang(after: Element, x: number, y: number, grid: SwordGrid, small = false): void {
    this.small = small;
    const at = `${x} ${y} ${grid.pixel} ${grid.x} ${grid.y}`;
    if (this.at !== at) {
      this.at = at;
      placeLayer(this.canvas, grid, x - HALF, y - ABOVE, 2 * HALF, ABOVE + BELOW);
      this.last = 0;
    }
    if (!this.canvas.isConnected) after.after(this.canvas); this.wake();
  }
  take(): void { cancelAnimationFrame(this.frame); this.frame = 0; this.canvas.remove(); }
  readonly wake = (): void => { if (!this.frame && this.canvas.isConnected) this.frame = requestAnimationFrame(this.draw); };
  private readonly draw = (now: number): void => {
    this.frame = 0; if (!this.canvas.isConnected) return; const times = clockTimes(this.game.querySelector(':scope > .play-clock')), g = this.canvas.getContext('2d')!; if (!times || !isReady()) { clearLayer(g); return; }
    const { turn } = times, calm = document.documentElement.dataset.motion === 'reduce', low = Math.min(turn ?? Infinity, times.match ?? Infinity) <= LOW || this.fell !== undefined;
    // At zero the engine plays what stands on the board, and the clock is full again: the scroll still says for a second what happened.
    if (turn !== undefined && this.before !== undefined && this.fell === undefined && this.before <= 250 && (turn <= 0 || turn > this.before + 1000)) this.fell = now;
    if (this.fell !== undefined && now - this.fell >= STAYS && (turn ?? 1) > 0) this.fell = undefined; this.before = turn;
    const waits = this.game.dataset.tray === 'wait'; this.his = waits ? this.his ?? now : undefined;
    if (now - this.last >= (low ? FRAME - 4 : 96)) {
      this.last = now; clearLayer(g); const foe = waits ? this.game.querySelector('.play-opp .play-opponent-name')?.textContent?.trim() ?? '' : undefined;
      (this.small ? drawSmallClocks : drawClocks)(g, HALF, ABOVE, { times: waits && turn !== undefined ? { ...times, turn: hisLeft(times.period, now - this.his!) } : times, foe, calm, ...this.fell !== undefined && { fell: now - this.fell } }, name => this.get(name, this.wake));
    }
    if (times.running || this.fell !== undefined || waits && turn !== undefined) this.wake(); else if (now !== this.last) { this.last = 0; this.wake(); }
  };
}
