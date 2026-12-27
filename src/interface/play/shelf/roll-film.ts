import { write } from '../page/letters';

/** A SCROLL LEAVES THE SHELF, as Saar approved it on 26 December (past-matches, window-unroll): it lifts, its two rolls take up the paper, the light of the room goes with it, and the closed scroll comes to its place above the board.
 * There it opens again (after/look.ts), when the board stands. On a phone its place is below the board (phone-unroll), so it needs twelve pictures more. Thirty pictures a second, as in the film. All places are dots. */
export const RATE = 30;
/** x and y: the middle of the closed scroll at its board. open: how high the paper is there. lift: the pictures of the way. */
const WINDOW = { wide: 718, tall: 937, x: 398, y: 73, open: 152, lift: 36 } as const, PHONE = { wide: 585, tall: 1266, x: 250, y: 918, open: 157, lift: 48 } as const;
const ease = (v: number, from: number, to: number) => { const x = Math.max(0, Math.min(1, (v - from) / (to - from))); return x * x * (3 - 2 * x); };
const arc = (v: number, from: number, to: number) => { const x = Math.max(0, Math.min(1, (v - from) / (to - from))); return 4 * x * (1 - x); };
const blend = (a: number, b: number, t: number) => Math.round(a * (1 - t) + b * t);
const sheet = (w: number, h: number) => { const made = document.createElement('canvas'); made.width = w; made.height = h; return made; };
const pen = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })!;
/** The paper on its two rolls: `left` and `right` dots of it are wound up. */
export function wound(paper: HTMLCanvasElement, left: number, right: number): HTMLCanvasElement {
  if (!left && !right) return paper;
  const { width: w, height: h } = paper, thick = (far: number) => 30 + Math.round(Math.sqrt(110 + .47 * far) - Math.sqrt(110)), m = thick(left), n = thick(right), wide = Math.max(m + n, w - left - right), made = sheet(wide, h), to = pen(made);
  if (wide > m + n) to.drawImage(paper, left + m, 0, w - right - n - left - m, h, m, 0, w - right - n - left - m, h);
  for (const [amount, size, end] of [[left, m, 0], [right, n, 1]] as const) {
    const extra = size - 30; to.save(); if (end) { to.translate(wide, 0); to.scale(-1, 1); }
    const lip = (x: number, across: number, at: number, room = across) => { to.save(); if (end) { to.translate(at + room, 0); to.scale(-1, 1); to.drawImage(paper, w - x - across, 0, across, h, 0, 0, room, h); } else to.drawImage(paper, x, 0, across, h, at, 0, room, h); to.restore(); };
    lip(0, 14, 0); if (extra) lip(13, 1, 14, extra); lip(14, 16, 14 + extra);
    const angle = amount / (11 + .011 * amount);
    if (amount > 2 && Math.cos(angle) > 0) { const u = Math.round(13 + extra / 2 + (9 + extra / 2) * Math.sin(angle)); to.fillStyle = '#eaca9b'; to.fillRect(u, 20, 1, h - 42); to.fillStyle = '#fff0c8'; to.fillRect(u + 1, 20, 1, h - 42); }
    if (wide > m + n) [60, 46, 33, 25, 17, 11, 6, 3].forEach((part, i) => { to.fillStyle = `rgba(99, 44, 18, ${part / 255 * Math.min(1, amount / 20)})`; to.globalCompositeOperation = 'source-atop'; to.fillRect(size + i, 21, 1, h - 42); });
    to.restore();
  }
  return made;
}
/** The same scroll, taller: rows of its middle are repeated, as in the open paper above the board. */
function taller(paper: HTMLCanvasElement, h: number): HTMLCanvasElement {
  const { width: w, height: from } = paper, made = sheet(w, h), to = pen(made); to.drawImage(paper, 0, 0, w, 40, 0, 0, w, 40);
  for (let y = 40; y < h - 40; y++) to.drawImage(paper, 0, 40 + (y - 40) % 10, w, 1, 0, y, w, 1); to.drawImage(paper, 0, from - 40, w, 40, 0, h - 40, w, 40); return made;
}
export interface Taken {
  phone: boolean;
  /** The page as it stands, without the scroll that leaves. */
  room: HTMLCanvasElement;
  /** The scroll with its words, and the same without any. */
  paper: HTMLCanvasElement; bare: HTMLCanvasElement;
  /** The cloth with the King, and its corner on the shelf. */
  cloth: HTMLCanvasElement; hook: readonly [x: number, y: number];
  /** The lower edge of the scroll on its shelf. */
  foot: number;
  /** Draws the shade of the scroll on the wood. */
  shade(to: CanvasRenderingContext2D, part: number): void;
}
/** Draws the way on `to`, and tells when the closed scroll hangs above the dark. `dark` is then the room without it. */
export function takeScroll(to: CanvasRenderingContext2D, { phone, room, paper, bare, cloth, hook, foot, shade }: Taken, signal: AbortSignal): Promise<{ dark: HTMLCanvasElement }> {
  const set = phone ? PHONE : WINDOW, { wide: WIDE, tall: TALL, lift: LIFT } = set, TRAVEL = paper.width / 2 - 34;
  const full = pen(room).getImageData(0, 0, WIDE, TALL), mixed = new ImageData(WIDE, TALL), low = new Uint8ClampedArray(full.data.length), far = new Uint8Array(WIDE * TALL), night = [8, 9, 22], x0 = WIDE >> 1, y0 = foot - 56, shown = sheet(WIDE, TALL), on = pen(shown);
  let most = 0; const way = new Float32Array(WIDE * TALL); for (let y = 0, i = 0; y < TALL; y++) for (let x = 0; x < WIDE; x++, i++) { way[i] = Math.hypot(1.3 * (y - y0), x - x0); if (way[i] > most) most = way[i]; }
  for (let i = 0; i < way.length; i++) far[i] = Math.round(way[i] * 255 / most);
  for (let i = 0; i < low.length; i++) low[i] = i % 4 === 3 ? 255 : night[i % 4] + Math.floor(((full.data[i] - night[i % 4]) * 11 + 32) / 64);
  const flag = (light: number, x: number, y: number, target = on) => { target.save(); const made = sheet(cloth.width, cloth.height), own = pen(made); own.drawImage(cloth, 0, 0); if (light < 64) { own.globalCompositeOperation = 'source-atop'; own.fillStyle = `rgba(8, 9, 22, ${1 - light / 64})`; own.fillRect(0, 0, made.width, made.height); } target.drawImage(made, x, y); target.restore(); };
  let lit = -1; const light = (spread: number) => {
    if (spread === lit) return; lit = spread; const table = Uint8Array.from({ length: 256 }, (_, i) => { const k = Math.max(0, Math.min(1, (280 * spread - i) / 25)); return Math.round(255 * k * k * (3 - 2 * k)); }), { data } = mixed;
    for (let i = 0, at = 0; i < far.length; i++, at += 4) { const part = table[far[i]]; for (let c = 0; c < 3; c++) data[at + c] = part === 255 ? full.data[at + c] : part ? low[at + c] + ((full.data[at + c] - low[at + c]) * part + 127) / 255 : low[at + c]; data[at + 3] = 255; }
  };
  const clothAt = (f: number) => [hook[0] + Math.round(5 * arc(f, 0, 15)) - Math.round(arc(f, 12, 24)), hook[1] + Math.round(-8 * ease(f, 0, 9) + 26 * ease(f, 10, 20) - 2 * arc(f, 20, 24)), blend(64, 11, ease(f, 14, 24))] as const;
  const draw = (f: number) => {
    light(1 - ease(f, 2, 24)); on.putImageData(mixed, 0, 0); if (f < 6) shade(on, (6 - f) / 6);
    const fly = ease(f, 18, LIFT), rise = f === 2 ? 2 : Math.round(16 * ease(f, 1, 11)) + (f === 1 ? 1 : 0), x = blend(x0, set.x, fly) + Math.round(6 * arc(f, 0, 17)) + (phone ? Math.round(46 * arc(f, 17, LIFT)) : 0), y = blend(y0 - rise, set.y, fly) - Math.round(phone ? 18 * arc(f, 8, 24) : 15 * arc(f, 16, LIFT)), up = ease(f, 0, 9);
    const roll = f <= 27 ? wound(paper, Math.round(TRAVEL * ease(f, 10, 27)), Math.round(TRAVEL * ease(f, 6, 26))) : wound(taller(bare, blend(paper.height, set.open, ease(f, 26, LIFT))), TRAVEL, TRAVEL);
    const left = x - (roll.width >> 1), top = y - (roll.height >> 1), under = sheet(roll.width, roll.height), own = pen(under); own.drawImage(roll, 0, 0); own.globalCompositeOperation = 'source-in'; own.fillStyle = '#0c0919'; own.fillRect(0, 0, under.width, under.height);
    on.save(); on.globalAlpha = .68 - .25 * up; on.drawImage(under, left + 1 + Math.round(3 * up), top + Math.round(3 + 11 * up)); on.restore(); on.drawImage(roll, left, top); const [cx, cy, bright] = clothAt(f); flag(bright, cx, cy);
    to.drawImage(shown, 0, 0);
  };
  return new Promise((done, stop) => {
    const began = performance.now(); let last = 0; signal.addEventListener('abort', () => stop(signal.reason), { once: true });
    const step = () => {
      if (signal.aborted) return; const f = Math.min(LIFT, 1 + Math.floor((performance.now() - began) * RATE / 1000)); if (f !== last) { last = f; draw(f); }
      if (f < LIFT) { requestAnimationFrame(step); return; }
      const dark = sheet(WIDE, TALL), own = pen(dark); light(0); own.putImageData(mixed, 0, 0); const [cx, cy, bright] = clothAt(LIFT); flag(bright, cx, cy, own); done({ dark });
    };
    step();
  });
}
/** Sets the words of a match on its scroll. */
export function letter(to: CanvasRenderingContext2D, x: number, y: number, { name, day, result, tone }: { name: string; day: string; result: string; tone: `#${string}` }, wide: number): void {
  write(to, name, { size: 24, tone: '#2b1825', x: x + 140, y: y + 40, anchor: 0 }); write(to, day, { size: 20, tone: '#79442e', x: x + 140, y: y + 73, anchor: 0 }); write(to, result, { size: 20, tone, x: x + wide - 65, y: y + 56, anchor: 1 });
}
