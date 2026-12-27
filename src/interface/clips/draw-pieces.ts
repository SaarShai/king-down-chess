/** What the clips of the rules draw: the choice of a new piece, the player's clock, the same board three times and the offered crown. */
import { K, colorOf, typeOf } from '../../rules/engine';
import { SPEED_TIMES, clockFace, incrementFlash } from '../play/solo-clock';
import { PIECES, type Script } from './script';
import { KIND, army, face, nameOf, type Actor, type Scene } from './motion';

interface Kit { rect(x: number, y: number, w: number, h: number, ink: string): void; put(key: string, x: number, y: number): void; write(word: string, x: number, y: number, ink: string): void; wideOf(word: string): number; disc(x: number, y: number, r: number, ink: string): void; font: Record<string, string[]>; plaque(word: string, x: number, y: number, w: number, h: number, on: boolean, pressed: boolean): void; WIDTH: number; /** the board: its upper left corner and its size */ board: readonly [x: number, y: number, w: number, h: number]; /** the upper edge of the tray, and its height */ top: number; tray: number }
/** Letters that only these clips need. */
export const GLYPHS: Record<string, string[]> = {
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'], F: ['1111', '1000', '1000', '1110', '1000', '1000', '1000'], b: ['1000', '1000', '1110', '1001', '1001', '1001', '1110'], P: ['1110', '1001', '1001', '1110', '1000', '1000', '1000'], A: ['0110', '1001', '1001', '1111', '1001', '1001', '1001'], '+': ['000', '000', '010', '111', '010', '000', '000'],
  0: ['0110', '1001', '1001', '1001', '1001', '1001', '0110'], 1: ['010', '110', '010', '010', '010', '010', '111'], 2: ['0110', '1001', '0001', '0010', '0100', '1000', '1111'], 3: ['1110', '0001', '0001', '0110', '0001', '0001', '1110'], 4: ['1001', '1001', '1001', '1111', '0001', '0001', '0001'],
  5: ['1111', '1000', '1110', '0001', '0001', '1001', '0110'], 6: ['0110', '1000', '1000', '1110', '1001', '1001', '0110'], 7: ['1111', '0001', '0001', '0010', '0010', '0100', '0100'], 8: ['0110', '1001', '1001', '0110', '1001', '1001', '0110'], 9: ['0110', '1001', '1001', '0111', '0001', '0001', '0110'],
};

const LINE = '#241827', GOLD = '#ffd768', PALE = '#fff3e0', WOOD = '#6f3519';
const part = (t: number, from: number, ms: number) => { const k = Math.max(0, Math.min(1, (t - from) / ms)); return k * k * (3 - 2 * k); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** The sand glass of the match's clock. */
const GLASS = ['#######', '.#...#.', '.#sss#.', '..#s#..', '...#...', '..#s#..', '.#.s.#.', '.#sss#.', '#######'];

export function extras(script: Script, { rect, put, write, wideOf, plaque, font, board, WIDTH, top, tray }: Kit) {
  const { picks, times, out, same, offer, rules } = script, SLOT = 80, slotAt = (n: number, all: number) => WIDTH / 2 + (n - (all - 1) / 2) * SLOT;
  const yes = [92, top + 40, 156, 34] as const, no = [WIDTH - 62, top + 40, 82, 34] as const;
  /** The middle of a control that only these clips have. */
  function controlAt(spot: string): readonly [number, number] | undefined {
    if (spot === 'accept') return [yes[0], yes[1]];
    const types = picks[0]?.types; if (spot[0] === '=' && types) return [Math.round(slotAt(types.findIndex(t => PIECES[t] === spot[1]), types.length)), top + 44];
  }
  const planks = (x: number, w: number) => { rect(x, top + 6, w, tray - 6, WOOD); for (const [y, c] of [[27, '#5a2a14'], [28, '#824222'], [52, '#5a2a14'], [53, '#824222']] as const) rect(x, top + y, w, 1, c); };
  const says = (word: string, x: number, y: number, ink: string) => write(word, x, y, ink);
  function sheet(t: number): void {
    const pick = picks.find(p => t >= p.at + 60 && t < p.until + 80); if (!pick) return; // the sheet of the match: one figure on each button
    const up = Math.max(0, 1 - (t - pick.at - 60) / 160), high = tray + 6, y = Math.round(top - 6 + up * high);
    const cut = Math.min(high, top + tray - y); if (cut < 8) return;
    rect(0, y, WIDTH, cut, LINE); rect(2, y + 2, WIDTH - 4, cut - 2, '#e9c896'); rect(2, y + 2, WIDTH - 4, 2, '#fbe6c6'); if (up) return;
    const taken = t >= pick.until - 130 ? script.taps.find(p => p.at === pick.until - 130)?.spot[1] : undefined;
    pick.types.forEach((type, i) => { const x = Math.round(slotAt(i, pick.types.length)), on = PIECES[type] === taken, dy = on ? 2 : 0;
      rect(x - 37, y + 8, 74, high - 12, LINE); rect(x - 36, y + 9 + dy, 72, high - 14 - dy, on ? GOLD : '#fbe6c6'); if (!on) rect(x - 36, y + high - 8, 72, 3, '#c79a62');
      put(`${KIND[type]}-${army(type | pick.side << 4)}-0`, x, y + high - 10 + dy); });
  }
  /** The player's clock with the figures of the match: red while it runs low, dull while it stands still. */
  function clock(t: number): void {
    const n = times.filter(p => t >= p.at).length - 1, now = times[n]; if (!now) return;
    const gain = !now.run && n ? now : undefined, rise = gain ? part(t, gain.at + 60, 300) : 1, old = gain && rise < 1 ? times[n - 1] : undefined; // the seconds go from End turn to the clock
    const left = old ? old.left - (gain!.at - old.at) : now.run ? now.left - (t - now.at) : now.left, ink = now.run || old ? '#ff7a5c' : '#c99a78', Y = top + 22;
    let x = 14; GLASS.forEach((row, j) => [...row].forEach((c, i) => { if (c !== '.') rect(x + i * 3, Y + j * 3 + 1, 3, 3, c === 's' ? GOLD : now.run && Math.floor(t / 250) % 2 ? '#ffffff' : ink); })); x += 28;
    for (const c of clockFace(left)) { font[c].forEach((row, j) => [...row].forEach((bit, i) => { if (bit === '1') { rect(x + i * 4 + 2, Y + j * 4 + 2, 4, 4, LINE); } })); font[c].forEach((row, j) => [...row].forEach((bit, i) => { if (bit === '1') rect(x + i * 4, Y + j * 4, 4, 4, ink); })); x += font[c][0].length * 4 + 4; }
    if (gain && t < gain.at + 1100) { const word = incrementFlash(SPEED_TIMES.fast.incrementMs), X = Math.round(mix(WIDTH - 72, x + 4, rise)), y = Math.round(mix(top + 20, Y, rise)), big = 3; let at = X; for (const c of word) { font[c].forEach((row, j) => [...row].forEach((bit, i) => { if (bit === '1') { rect(at + i * big + 1, y + j * big + 2, big + 1, big + 1, LINE); rect(at + i * big, y + j * big, big, big, GOLD); } })); at += (font[c][0].length + 1) * big; } }
    if (out !== undefined && t >= out + 300) { planks(WIDTH - 140, 140); says('Out of time:', WIDTH - 126, top + 18, PALE); says('you lose.', WIDTH - 126, top + 42, GOLD); }
  }
  /** Each time that the board of the start is there again, a small picture of it goes into the tray. */
  function boards(t: number): void {
    if (!same.length) return; const [bx, by, bw, bh] = board, W = 50, H = 40;
    const last = same[2] + 260, done = t >= last;
    const Y = top + 21; for (const i of [0, 1, 2]) { rect(12 + i * 58, Y - 2, W + 4, H + 4, LINE); rect(14 + i * 58, Y, W, H, '#5a2a14'); }
    [0, 1, 2].forEach(i => { const X = 14 + i * 58, at = i ? same[i] : 200, k = part(t, at, 260); if (t < at) return;
      if (k < 1) { const x = mix(bx, X, k), y = mix(by, Y, k), w = Math.round(mix(bw, W, k)), h = Math.round(mix(bh, H, k)); for (const [a, b, c, d] of [[x, y, w, 4], [x, y + h - 4, w, 4], [x, y, 4, h], [x + w - 4, y, 4, h]] as const) rect(a, b, c, d, GOLD); return; }
      if (done) rect(X - 2, Y - 2, W + 4, H + 4, Math.floor((t - last) / 160) % 2 && t < last + 700 ? '#ffffff' : GOLD);
      for (let r = 0; r < 4; r++) for (let f = 0; f < 5; f++) { const q = script.origin + f + (3 - r) * 8, pc = script.start.board[q]; rect(X + f * 10, Y + r * 10, 10, 10, ((q & 7) + (q >> 3)) % 2 ? '#c4ac89' : '#6d8b8f'); if (pc) { rect(X + f * 10 + 1, Y + r * 10 + 1, 8, 8, LINE); rect(X + f * 10 + 2, Y + r * 10 + 2, 6, 6, colorOf(pc) ? '#3b3f63' : '#ffffff'); } } });
    if (done) { planks(WIDTH - 140, 140); says('Same board', WIDTH - 136, top + 18, PALE); says('3 times: draw.', WIDTH - 136, top + 42, GOLD); }
  }
  /** The two answers of the match, and the end. */
  function answers(t: number): void {
    if (!offer) return; const up = offer.at + 1250; if (t < up) return; planks(0, WIDTH);
    if (t < offer.until + 160) { const hop = t < up + 80 ? 3 : 0; plaque('Accept his crown', yes[0], yes[1] - hop, yes[2], yes[3], true, t >= offer.until); plaque('Play on', no[0], no[1] - hop, no[2], no[3], true, false); }
    else if (t >= offer.until + 900) says('You win.', Math.round(WIDTH / 2 - wideOf('You win.') / 2), top + 32, GOLD);
  }
  function draw(t: number): void { sheet(t); clock(Math.max(0, t)); boards(t); answers(t); }
  /** Kings that do more than stand: one that has lost on time, and one that gives up his crown. */
  function pose(t: number, s: Scene): void {
    const mine = script.start.turn, king = (own: boolean) => s.actors.find(a => typeOf(a.code) === K && (colorOf(a.code) === mine) === own);
    const stand = (a: Actor, name: string) => { a.frame = `${nameOf(a.code, rules)}-${name}-${army(a.code)}`; };
    if (out !== undefined && t >= out + 120) { const a = king(true), u = t - out - 120; if (a) { stand(a, u < 260 ? 'buckle' : 'kneel'); if (u < 80) a.look = 'white'; crown(s, a, mix(a.x, a.x + .62, part(u, 60, 420)), mix(50, 0, part(u, 60, 420)) + 16 * Math.sin(Math.PI * part(u, 60, 420))); } }
    if (offer && t >= offer.at) { const a = king(false), me = king(true), u = t - offer.at, v = t - offer.until; if (!a || !me) return; face(a, me.x - a.x);
      stand(a, u < 420 ? 'greet' : u < 760 ? 'midway' : v < 140 ? 'offer' : 'kneel'); const side = Math.sign(me.x - a.x);
      if (u > 760 && v < 0 && (u - 760) % 900 < 380) { const r = Math.round(13 * Math.sin(Math.PI * ((u - 760) % 900) / 380)); s.sparks.push(pen => { const [x, y] = pen.foot(a.x, a.y); pen.star(x + side * 26, y - 48, r, '#f2b73d'); pen.star(x + side * 26, y - 48, r >> 1, '#fdf3dc'); }); } // the crown shines on his hands
      if (v < 140) return; const k = part(v, 140, 760);
      crown(s, a, mix(a.x + .5 * side, me.x, k), mix(38, 62, k) + 46 * Math.sin(Math.PI * k), mix(a.y, me.y, k)); if (k >= 1) stand(me, 'cheer'); }
  }
  /** The crown of `a` alone, so many pixels over the ground. */
  function crown(s: Scene, a: Actor, x: number, up: number, y = a.y): void { s.sparks.push(pen => { const [X, Y] = pen.foot(x, y); put(`${nameOf(a.code, rules)}-crown-0-${army(a.code)}`, X, Y - Math.round(up)); }); }
  return { controlAt, draw, pose };
}
