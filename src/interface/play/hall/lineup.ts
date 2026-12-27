import './lineup.css';
import { FIRST_DEAL } from '../../../first-deal';
import { reducedMotion } from '../fx';
import { drawLineupName, setSaveButton } from '../lineup-button';
import { openLineupList } from '../lineup-list';
import { PIECES as NAMES } from '../lineup-settings';
import { openLineups } from '../lineup-editor';
import { at, F, plan, type Kind } from '../lineup-way';
import { isReady, ready, sizeOf, widthOf, write } from '../page/letters';
import { seatKing, type Seats } from '../setup-rules';
import { homeNow } from './asked';
import { FOLDER } from './homes';


interface Stage {
  /** The canvas: its upper edge in the picture, its width and its height. */
  top: number; wide: number; tall: number;
  /** The middles of the eight stones, the line on which the pieces stand, and the middle line of the words. */
  files: readonly number[]; base: number; rail: number;
  /** The middles of the arrows, of the name, of Shuffle, and the line between them. */
  back: number; name: number; next: number; joint: number; shuffle: number; middle: number;
  /** Buttons: left edge, upper edge, width, height. A piece has its left edge from the middle of its stone. */
  press: Record<'piece' | 'back' | 'next' | 'shuffle', readonly [x: number, y: number, w: number, h: number]>;
  /** The golden stones: two rows of 84 dots, which begin at this row of the picture. */
  gold: string; from: number;
}
const WINDOW: Stage = { top: 480, wide: 718, tall: 192, files: [90, 167, 244, 321, 397, 474, 551, 628], base: 589, rail: 640, back: 171, name: 306, next: 441, joint: 461, shuffle: 513, middle: 359,
  press: { piece: [-38, 528, 76, 76], back: [138, 604, 66, 66], next: [405, 604, 66, 66], shuffle: [471, 604, 95, 66] }, gold: 'e/lineup-gold', from: 528 };
/** Three dots are two pixels: the edges of a canvas lie on whole pixels, or its rows would not all be of one height. */
const PHONE: Stage = { top: 723, wide: 585, tall: 207, files: [55, 122, 190, 258, 326, 394, 462, 529], base: 836, rail: 892, back: 74, name: 228, next: 382, joint: 412, shuffle: 464, middle: 292,
  press: { piece: [-33, 772, 66, 76], back: [33, 848, 82, 82], next: [341, 848, 82, 82], shuffle: [423, 848, 88, 82] }, gold: 'phone/lineup/gold', from: 775 };
/** The room of the name and of a rule, and how high a piece rises when you hold it. The gear and Sign in of the window step aside for the title, which stands higher here. */
const RULE = 420, HELD = 18, GEAR = [658, 6], SIGN = [14, 134];
const HEAVY = 'RGKLSO';
/** The dust at both feet when a piece lands, picture by picture: beside the foot, above it, and the tone. */
type Dust = readonly (readonly (readonly [x: number, y: number, tone: number])[])[];
const PUFF: Dust = [[[11, 0, 2], [12, 0, 1], [13, 0, 1], [14, 0, 2], [11, -1, 1], [12, -1, 0], [13, -1, 0], [14, -1, 1], [15, -1, 2], [12, -2, 0], [13, -2, 1], [14, -2, 2]], [[13, 0, 2], [14, 0, 1], [15, 0, 2], [13, -1, 1], [14, -1, 0], [15, -1, 0], [16, -1, 1], [17, -1, 2], [14, -2, 0], [15, -2, 0], [16, -2, 1], [17, -2, 2], [15, -3, 1]], [[15, -1, 2], [16, -1, 1], [17, -1, 2], [15, -2, 1], [16, -2, 0], [17, -2, 0], [18, -2, 1], [19, -2, 2], [16, -3, 0], [17, -3, 1], [18, -3, 1], [17, -4, 1]], [[17, -3, 1], [18, -3, 0], [19, -3, 1], [21, -2, 2], [18, -4, 0], [19, -4, 1], [21, -3, 1]], [[18, -4, 1], [19, -4, 0], [19, -5, 1], [22, -4, 2]], [[20, -6, 1], [21, -6, 0], [23, -5, 2]], [[21, -7, 1], [24, -6, 2]], [[23, -8, 2]]];
const THUD: Dust = [[[11, 0, 2], [12, 0, 1], [13, 0, 1], [14, 0, 1], [15, 0, 2], [16, 0, 2], [11, -1, 1], [12, -1, 0], [13, -1, 0], [14, -1, 0], [15, -1, 1], [16, -1, 1], [17, -1, 2], [12, -2, 0], [13, -2, 0], [14, -2, 1], [15, -2, 1], [16, -2, 2], [13, -3, 1], [14, -3, 0]], [[14, 0, 2], [15, 0, 1], [16, 0, 1], [17, 0, 2], [18, 0, 2], [13, -1, 2], [14, -1, 1], [15, -1, 0], [16, -1, 0], [17, -1, 0], [18, -1, 1], [19, -1, 2], [20, -1, 2], [14, -2, 1], [15, -2, 0], [16, -2, 0], [17, -2, 0], [18, -2, 1], [19, -2, 1], [20, -2, 2], [15, -3, 0], [16, -3, 0], [17, -3, 1], [18, -3, 1], [19, -3, 2], [16, -4, 1], [17, -4, 0]], [[16, -1, 2], [17, -1, 1], [18, -1, 1], [19, -1, 2], [20, -1, 2], [15, -2, 1], [16, -2, 0], [17, -2, 0], [18, -2, 0], [19, -2, 1], [20, -2, 1], [21, -2, 2], [16, -3, 0], [17, -3, 0], [18, -3, 1], [19, -3, 1], [20, -3, 2], [21, -3, 1], [22, -3, 2], [17, -4, 0], [18, -4, 1], [19, -4, 1], [21, -4, 0], [18, -5, 1]], [[17, -2, 2], [18, -2, 1], [19, -2, 2], [22, -2, 2], [23, -2, 1], [17, -3, 1], [18, -3, 0], [19, -3, 0], [20, -3, 1], [22, -3, 1], [23, -3, 0], [24, -3, 2], [18, -4, 0], [19, -4, 1], [20, -4, 1], [23, -4, 1], [19, -5, 1]], [[18, -4, 1], [19, -4, 0], [20, -4, 1], [23, -3, 2], [24, -3, 1], [19, -5, 0], [20, -5, 1], [24, -4, 0], [25, -4, 1], [20, -6, 1]], [[20, -5, 1], [21, -5, 0], [20, -6, 1], [25, -4, 2], [26, -4, 1], [25, -5, 1]], [[21, -7, 1], [22, -7, 0], [26, -6, 2]], [[23, -8, 1], [27, -7, 2]]];
/** Cool on the side of the moon, warm on the side of the river. */
const COLD = ['#e8e0f2', '#a89cbe', '#584c70'] as const, WARM = ['#f6dec4', '#c09888', '#684c5c'] as const;

/** The files of the figures have no empty sides, but a figure of the board does not stand on the middle of its drawing: how many dots it stands to the left of that, and the width that its shadow goes by. */
const STAND: Record<string, readonly [left: number, wide: number]> = { archer: [3, 52], beast: [-6, 66], bishop: [-2, 44], 'king-flame': [-2, 50], 'king-mud': [-5, 62], 'king-shadow': [4, 56], 'king-spirit': [0, 48], 'king-stratus': [-2, 46], knight: [0, 50], maester: [-2, 44], ogre: [-3, 64], paladin: [-1, 68], rook: [-3, 64] };
interface Figure { image: CanvasImageSource; /** From its left edge to its place. */ foot: number; h: number; wide: number; glow: HTMLCanvasElement; rims: readonly [cold: HTMLCanvasElement, warm: HTMLCanvasElement] }
const figures = new Map<string, Promise<Figure>>();
const load = (src: string) => new Promise<HTMLImageElement>((done, fail) => { const image = new Image(); image.onload = () => done(image); image.onerror = fail; image.src = src; });
const canvasOf = (w: number, h: number) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return [canvas, canvas.getContext('2d', { willReadFrequently: true })!] as const; };
/** The pictures of the pieces beside the board are the figures of the board, eight times larger. */
function figure(file: string): Promise<Figure> {
  let made = figures.get(file);
  if (!made) figures.set(file, made = load(`/ui/pixel/${file}.webp`).then((large): Figure => {
    const w = large.naturalWidth / 8, h = large.naturalHeight / 8, [image, pen] = canvasOf(w, h); pen.imageSmoothingEnabled = false; pen.drawImage(large, 0, 0, w, h);
    const { data } = pen.getImageData(0, 0, w, h), on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 127, near = (x: number, y: number) => { for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) if (on(x + u, y + v)) return true; return false; };
    // Two dots of room: a line of one dot all round for a piece that you hold, and a dark one with a lit side for a piece in the air.
    const line = (ink: (x: number, y: number) => string | false) => { const [canvas, own] = canvasOf(w + 4, h + 4); for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) if (!on(x, y) && near(x, y)) { const colour = ink(x, y); if (colour) { own.fillStyle = colour; own.fillRect(x + 2, y + 2, 1, 1); } } return canvas; };
    const rim = (lit: string) => line((x, y) => on(x - 1, y + 1) ? lit : '#140d24');
    const [left, wide] = STAND[file.slice(0, -2)] ?? [0, w];
    return { image, foot: Math.floor(w / 2) + left, h, wide, glow: line(() => '#fff2a2'), rims: [rim('#dde6ff'), rim('#ffeec6')] };
  }).catch(error => { figures.delete(file); throw error; }));
  return made;
}
const stones = new Map<string, Promise<HTMLImageElement>>();
function gold({ gold }: Stage): Promise<HTMLImageElement> {
  let made = stones.get(gold); if (!made) stones.set(gold, made = load(`${FOLDER}${gold}.webp`).catch(error => { stones.delete(gold); throw error; }));
  return made;
}

/** Where a place of the row lies between its stones. */
const across = ({ files }: Stage, file: number) => { const a = Math.max(0, Math.min(6, Math.floor(file))); return Math.round(files[a] + (file - a) * (files[a + 1] - files[a])); };
function shade(pen: CanvasRenderingContext2D, x: number, y: number, wide: number, lift: number): void {
  const less = Math.max(.25, 1 - lift / 108), w = Math.round(Math.min(26, Math.floor(wide / 2) + 1) * less ** .42);
  for (const [rx, ry, ink] of [[w + 4, 7, 55], [w, 5, 118], [w - 6, 3, 162]]) for (let j = -ry; j <= ry; j++) {
    const q = Math.abs(j) / (ry + .25), span = Math.round(rx * Math.sqrt(Math.max(0, 1 - q * q))); pen.fillStyle = `rgb(21 15 37 / ${(Math.floor(Math.round(ink * less) * (1 - .4 * q)) / 255).toFixed(4)})`; pen.fillRect(x - span, y + j, 2 * span + 1, 1);
  }
}
/** An arrow cut in the stone. */
function arrow(pen: CanvasRenderingContext2D, x: number, y: number, way: -1 | 1, down: boolean): void {
  const row = (j: number, half: number, ink: string, by = 0, v = 0) => { pen.fillStyle = ink; pen.fillRect(x + way * (5 - Math.abs(j)) - half + by, y + j + v, 2 * half + 1, 1); };
  if (down) { for (let j = -12; j < 13; j++) { row(j, 4, '#584153', 0, 1); row(j, 4, '#0d0817'); } x -= way * 2; y++; }
  for (let j = -10; j < 11; j++) { row(j, 3, '#100d1b', 1, 1); row(j, 3, '#20152a'); row(j, 3, '#22162e', 0, -1); }
  for (let j = -9; j < 10; j++) { if (down) { row(j, 3, '#b8542a', 0, 1); row(j, 2, '#ffa231'); } row(j, 1, down ? '#ffdb84' : '#dcc6b6'); if (j < 0) { pen.fillStyle = '#fff9d9'; pen.fillRect(x + way * (5 - Math.abs(j)), y + j, 1, 1); } }
}

type Press = '' | 'back' | 'next' | 'shuffle';
class Row {
  readonly element = document.createElement('div');
  private readonly pen: CanvasRenderingContext2D;
  private readonly heard = document.createElement('p');
  private readonly save: HTMLButtonElement;
  private readonly pieces: HTMLButtonElement[];
  private readonly open: HTMLButtonElement;
  private seats!: Seats; private change!: (next: Seats) => void; private editor!: NonNullable<ReturnType<typeof openLineups>>;
  private rule = ''; private late?: ReturnType<typeof setTimeout>;
  private down: Press = ''; private held = -1; private left = -1; private since = 0; private turn = 0;
  constructor(readonly stage: Stage) {
    const { element } = this, { top, wide, tall, files, press } = stage, [canvas, pen] = canvasOf(wide, tall); this.pen = pen; Object.assign(canvas.style, { top: `${top}px`, width: `${wide}px`, height: `${tall}px` }); element.className = 'hall-lineup'; element.setAttribute('role', 'group'); element.ariaLabel = 'Lineup'; canvas.ariaHidden = 'true'; this.heard.className = 'kd-sr'; this.heard.setAttribute('role', 'status');
    const button = (label: string, [x, y, w, h]: readonly number[], run: () => void) => { const made = document.createElement('button'); made.type = 'button'; made.ariaLabel = label; made.addEventListener('click', run); Object.assign(made.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return made; };
    const key = (what: Exclude<Press, ''>, label: string, run: () => void) => { const made = button(label, press[what], run), set = (now: Press) => { this.down = now; this.still(); }; made.addEventListener('pointerdown', () => set(what)); for (const end of ['pointerup', 'pointercancel', 'pointerleave']) made.addEventListener(end, () => { if (this.down) set(''); }); return made; };
    const [left, y, w, h] = press.piece;
    // The phone floor spans 540 dots. Give every file its whole tile, including the gaps.
    this.pieces = files.map((x, i) => button('', stage === PHONE ? [22 + i * 67.5, y, 67.5, h] : [x + left, y, w, h], () => this.touch(i)));
    const start = press.back[0] + press.back[2];
    this.save = button('Save lineup', [start, press.back[1], press.back[3], press.back[3]], () => void this.toggle());
    this.open = button('Lineups', [start, press.back[1], press.next[0] - start, press.back[3]], () => {
      const editor = this.editor;
      openLineupList(editor.candidate, () => this.refresh(), {
        order: editor.draft.back,
        load: order => { if (this.element.isConnected) this.act('step', () => this.editor.select(order)); },
      });
    });
    this.open.setAttribute('aria-haspopup', 'dialog');
    this.save.className = 'lineup-save';
    element.append(canvas, ...this.pieces, key('back', 'Previous lineup', () => this.act('step', () => this.editor.step(-1))), this.save, this.open, key('next', 'Next lineup', () => this.act('step', () => this.editor.step(1))), key('shuffle', 'Shuffle', () => this.act('shuffle', () => this.editor.random())), this.heard);
  }
  private async toggle() {
    const editor = this.editor, order = editor.draft.back;
    const error = await editor.toggle();
    if (editor !== this.editor || editor.draft.back !== order) return;
    clearTimeout(this.late);
    this.rule = error;
    this.heard.textContent = error || (editor.saved ? `${editor.name} saved` : 'Lineup removed');
    this.words();
    this.still();
    if (error) this.late = setTimeout(() => { this.rule = ''; this.still(); }, 2500);
  }
  refresh() { this.editor.refresh(); this.words(); this.still(); }
  /** False when these seats have no lineup to choose. */
  set(seats: Seats, change: (next: Seats) => void): boolean {
    const editor = editorOf(seats); if (!editor) return false;
    this.seats = seats; this.change = change; this.editor = editor; clearTimeout(this.late); this.rule = ''; this.held = this.left = -1; this.turn++; this.words(); this.still(); return true;
  }
  /** Your row as you see it: Black looks from the other side. */
  private get row(): string { const { back, player } = this.editor.draft; return player ? [...back].reverse().join('') : back; }
  private file(letter: string): string { const { draft } = this.editor; return `${letter === 'K' ? `king-${seatKing(draft, true).toLowerCase()}` : NAMES[letter].toLowerCase()}-${draft.player ? 'b' : 'w'}`; }
  private words(): void {
    setSaveButton(this.save, this.editor);
    const { back, next } = this.stage.press, left = back[0] + back[2] + (this.save.hidden ? 0 : back[3]);
    this.open.ariaLabel = `Lineups, ${this.editor.name}`;
    Object.assign(this.open.style, { left: `${left}px`, width: `${next[0] - left}px` });
    this.element.ariaLabel = `Lineup, ${this.editor.name}`;
    [...this.row].forEach((letter, i) => { this.pieces[i].ariaLabel = `${NAMES[letter]}, ${'abcdefgh'[this.editor.draft.player ? 7 - i : i]}${this.editor.draft.player ? 8 : 1}`; this.pieces[i].ariaPressed = String(this.held === i); }); }
  /** A piece rises when you take it, and the one before it sinks. */
  private hold(i: number): void { this.left = this.held; this.held = i; this.since = performance.now(); }
  private act(kind: Kind, run: () => void): void {
    const from = this.row, before = this.editor.draft; run(); if (this.editor.draft === before) return;
    clearTimeout(this.late); this.rule = ''; this.hold(-1); this.seats = { ...this.seats, draft: this.editor.draft }; this.change(this.seats); this.words();
    this.heard.textContent = `${this.editor.name}. ${[...this.row].map(letter => NAMES[letter]).join(', ')}`; void this.go(from, kind);
  }
  /** The first press takes a piece, and the second one changes the places of the two. The same piece again puts it down. */
  private touch(i: number): void {
    const from = this.held;
    if (from < 0 || from === i || this.row[from] === this.row[i]) { this.hold(from === i ? -1 : i); this.words(); this.still(); return; }
    const { player } = this.editor.draft, square = (n: number) => player * 56 + (player ? 7 - n : n); let error: string | null = null; this.act('swap', () => { error = this.editor.swap(square(from), square(i)); });
    if (!error) return;
    this.hold(-1); this.words(); this.still();
  }
  /** The row at rest. */
  private still(): void { this.turn++; void this.go(this.row); }
  private async go(from: string, kind?: Kind): Promise<void> {
    const turn = ++this.turn, to = this.row, moves = kind && from !== to && !reducedMotion() && !document.hidden, names = [...new Set(from + to)];
    const [sheet, ...art] = await Promise.all([gold(this.stage).catch(() => undefined), ...names.map(letter => figure(this.file(letter)).catch(() => undefined)), ready().catch(() => {})]); if (turn !== this.turn) return;
    const drawn = new Map(names.map((letter, n) => [letter, art[n] as Figure | undefined])), ways = moves ? plan(from, to, kind) : [], end = Math.max(0, ...ways.flatMap(({ legs }) => legs.map(leg => leg.end))), start = performance.now();
    const pair = kind === 'swap' ? ways.filter(way => way.legs.length).map(way => way.file) : [];
    const { stage } = this, { files } = stage, base = stage.base - stage.top;
    const frame = () => {
      if (turn !== this.turn || !this.element.isConnected && moves) return; const ms = performance.now() - start, { pen } = this, goes = moves && ms < end + 8 * F, t = reducedMotion() ? 1 : Math.min(1, (performance.now() - this.since) / (9 * F)), up = HELD * t * t * (3 - 2 * t);
      pen.clearRect(0, 0, stage.wide, stage.tall); this.strip();
      const light = (file: number, much: number) => { if (!sheet || much <= .04) return; pen.globalAlpha = much; pen.drawImage(sheet, files[file] - 50, 84 * (file % 2), 100, 84, files[file] - 50, stage.from - stage.top, 100, 84); pen.globalAlpha = 1; };
      if (this.held >= 0) light(this.held, 1); if (goes) for (const file of pair) light(file, Math.max(0, 1 - ms / end));
      const spots = (goes ? ways : [...to].map((piece, file) => ({ file, piece, legs: [] }))).map(way => { const spot = at(way, ms), held = !goes && way.file === this.held; return { ...spot, lift: held ? up : t < 1 && (way.legs[0]?.from ?? way.file) === this.left ? Math.max(spot.lift, HELD - up) : spot.lift, held, flies: goes && way.legs.some(leg => ms >= leg.start && ms < leg.end) }; }).sort((a, b) => a.near - b.near || a.file - b.file);
      for (const spot of spots) { const art = drawn.get(spot.piece); if (art) shade(pen, across(stage, spot.file), base + Math.round(spot.near), art.wide, Math.max(0, spot.lift)); }
      for (const { piece, file, near, lift, held, flies } of spots) {
        const art = drawn.get(piece); if (!art) continue; const left = across(stage, file) - art.foot, top = base + Math.round(near) - art.h - Math.round(lift);
        if (held) pen.drawImage(art.glow, left - 2, top - 2); else if (flies && lift >= 2) pen.drawImage(art.rims[file >= 4 ? 1 : 0], left - 2, top - 2); pen.drawImage(art.image, left, top);
      }
      if (goes) for (const { piece, legs } of ways) for (const leg of legs) { const dust = (HEAVY.includes(piece) ? THUD : PUFF)[Math.floor((ms - leg.end) / F)]; if (ms >= leg.end && dust) for (const [dx, dy, tone] of dust) { pen.fillStyle = (leg.to >= 5 ? WARM : COLD)[tone]; for (const side of [-1, 1]) pen.fillRect(files[leg.to] + side * dx, base + dy, 1, 1); } }
      if (goes || t < 1) requestAnimationFrame(frame);
    };
    frame();
  }
  private strip(): void {
    if (!isReady()) return; const { pen, down, rule, stage } = this, rail = stage.rail - stage.top, edge = '#120c1e', lit = down === 'shuffle';
    if (rule) { let size = 20; while (size > 14 && widthOf(rule, sizeOf(size)) > RULE) size--; write(pen, rule, { size: sizeOf(size), tone: ['#fff6e4', '#dfc4bb'], edge, x: stage.middle, y: rail }); return; }
    arrow(pen, stage.back, rail - 1, -1, down === 'back'); arrow(pen, stage.next, rail - 1, 1, down === 'next');
    const { back, next } = stage.press, start = back[0] + back[2];
    drawLineupName(pen, this.editor.name, Math.floor((start + next[0]) / 2), rail, next[0] - start, 24, false, this.editor.candidate ? this.editor.saved : undefined, back[3]);
    for (const [x, ink] of [[stage.joint, '#0d0918'], [stage.joint + 1, '#3c3352']] as const) { pen.fillStyle = ink; pen.fillRect(x, rail - 15, 1, 30); }
    write(pen, 'Shuffle', { size: 20, tone: lit ? ['#ffedaf', '#e2ac64'] : ['#e6d2b6', '#b89c86'], edge, x: stage.shuffle, y: rail + 1 + Number(lit) });
  }
}

const rows = new WeakMap<HTMLElement, Row>();
export const refreshLineup = (home: HTMLElement) => rows.get(home)?.refresh();
/** The first full match keeps the row that the battles have taught. */
const editorOf = (seats: Seats) => openLineups(seats, seats.draft.back === FIRST_DEAL && !seats.draft.options.lineup);
/** There is a lineup to choose for these seats, and Home is the castle. */
export const standsLineup = (seats: Seats | null): seats is Seats => !!seats && homeNow() === 'e' && !!editorOf(seats);
/** Puts your lineup before the castle, after layHall. Without a lineup the place stands as it is painted. On a phone the hall has the painting and the places of its stones (homes.ts). */
export function layLineup(home: HTMLElement, seats: Seats | null, change: (next: Seats) => void): void {
  const stage = home.dataset.hall === 'e' ? WINDOW : home.dataset.hall === 'phone-e' ? PHONE : undefined; let row = rows.get(home);
  if (row && row.stage !== stage) { row.element.remove(); rows.delete(home); row = undefined; } if (seats && stage && !row) rows.set(home, row = new Row(stage));
  const stands = !!row && !!seats && row.set(seats, change); home.toggleAttribute('data-lineup', stands); if (!stands) { row?.element.remove(); return; }
  if (row!.element.parentElement !== home) home.append(row!.element); if (stage === PHONE) return;
  home.style.setProperty('--place', `url('${FOLDER}e/lineup.webp')`);
  for (const [key, [x, y]] of [['gear', GEAR], ['sign', SIGN]] as const) { const { style } = home.querySelector<HTMLElement>(`[data-stone=${key}]`) ?? {}; style?.setProperty('--x', `${x}px`); style?.setProperty('--y', `${y}px`); }
}
