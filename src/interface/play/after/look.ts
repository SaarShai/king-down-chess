import './look.css';
import { drawBottom, drawTop, type Outcome } from './end';
import { PLATE, drawLookPhone } from './look-phone';
import { fit, isReady, ready, widthOf, write } from '../page/letters';
import { write as print } from '../../../render/lands/imprint';
import { clearLayer, gridOf, inkBox, placeLayer, watchCourt } from '../../../render/lands/sword-grid';
import { edge } from '../../../render/lands/light';
import { lookInStone, type LookMarks } from '../../../render/lands/stone';
import { picture } from '../../../render/lands/sword';
import { SHIFT, chain } from '../../../render/lands/sword-phone';
import { reducedMotion } from '../fx';


export interface LookTurn { /** The step of the record after which this turn ends. */ step: number; /** The move that it belongs to. */ move: number; side: 0 | 1; /** What the scroll writes, such as `Queen e2→d3`. */ text: string }
export interface LookHost {
  game: HTMLElement; kind: 'match' | 'after' | 'past'; turns: readonly LookTurn[];
  /** On a phone of 390 x 844 the page has 585 x 1266 dots (past-matches, phone-opened; phone-match, frost-open and frost-back). */
  phone?: boolean;
  /** The step that the page opens on. The last one when it is missing. */
  from?: number;
  /** The board of a step, and its marks in the stone. */
  show(step: number): LookMarks | undefined;
  /** What a listener hears, and what the decree says after a match. */
  say(step: number): string;
  /** The turn that cost the match, and what it cost. */
  cost?: { step: number; line: string };
  /** Starts the match again from this step. Missing with a friend: then you only look. */
  play?(step: number): void;
  /** `past`: a match from the shelf (shelf/past-page.ts). Its scroll names it, and opens out of the dark room where it was wound up. */
  past?: { name: string; day: string; result: string; tone: `#${string}`; /** Only with an account that keeps matches: takes this one from the player's shelf. */ hide?(): Promise<void>; /** The sword asks first: a hidden match does not come back. */ asks?(): void; dark?: HTMLCanvasElement;
    /** The page is closed. With `cover` the dark room and the wound-up scroll still lie over everything, until the caller takes them away. */ left(cover?: { dark: HTMLCanvasElement; close(): void }): void };
  friend?: string; words: { title: string; play: string; hide: string; sure: string; again: string; moves: string; close: string };
  close(): void;
}
/** The middle of the plate, and the half length of the way of the gem. */
const AT = { match: [448, 785], past: [448, 785], after: [359, 785] } as const, HALF = 180;
/** The open paper: its corner, the first row and the way from row to row, the window in which it moves. */
const PAPER = { x: 152, y: -3, row: 73, pitch: 37, window: [190, 20, 400, 106], columns: [247, 429], room: 149 } as const;
/** The places of a past match in the window and on a phone. paper: the open paper. sheet: how far its words lie from those of the window. sword and menu: from their places in the window. dark: the middle of the wound-up scroll. */
const WINDOW = { wide: 718, tall: 937, plate: [448, 785], paper: [152, -3, 492, 153], sheet: [0, 0], shade: 2, sword: [0, 0], menu: [679, 39], dark: 398 } as const;
const PHONE = { wide: 585, tall: 1266, plate: [292, 1044], paper: [12, 840, 476, 157], sheet: [-10, 2], shade: 4, sword: [-168, 279], menu: [526, 918], dark: 250 } as const;
/** In the match the sword stays where it lies. */
const PLAYED = { ...PHONE, sword: SHIFT.sword } as const;

/** The plain table already reserves a panel beside or below the board. Keep the
 * scroll, slider and blade together there, even as the browser changes height. */
function onTray(game: HTMLElement, page: HTMLElement, art: HTMLCanvasElement): ResizeObserver {
  const px = (part: string) => parseFloat(game.style.getPropertyValue('--t-' + part));
  const place = () => {
    const box = game.getBoundingClientRect(), x = px('wait-x'), y = px('top'), width = px('wait-w'), height = box.height - y;
    const scale = Math.min(1, width / art.width, (height - 22) / art.height);
    page.style.zoom = String(scale);
    page.style.left = `${(box.left + x + width / 2) / scale - art.width / 2}px`;
    page.style.top = `${(box.top + y + height / 2) / scale - art.height / 2}px`;
    page.style.setProperty('--touch', `${Math.ceil(44 / scale)}px`);
  };
  page.dataset.onTray = '';
  page.style.width = `${art.width}px`; page.style.height = `${art.height}px`;
  page.style.setProperty('--mid', `${art.width / 2}px`);
  const observer = new ResizeObserver(place); observer.observe(game); place();
  return observer;
}

/** One step of the film of the scroll. */
const BEAT = 1000 / 60;
/** The scroll of a past match opens in 26 pictures of the film. */
const PULL = 52;

/** Where the gem stands for a turn. */
export const seat = (index: number, all: number, half: number = HALF) => Math.round(2 * half * index / Math.max(1, all)) - half;
/** The first dots of the cuts below the way: a long one ends a pair. When they would touch, only every second, fourth, … pair keeps one. */
export function cutsOf(turns: readonly Pick<LookTurn, 'side'>[], half: number = HALF): { x: number; long: boolean }[] {
  const all = turns.length, gap = 2 * half / Math.max(1, all), every = 2 ** Math.max(0, Math.ceil(Math.log2(5 / gap)));
  return Array.from({ length: all + 1 }, (_, i) => ({ i, x: seat(i, all, half), long: !i || turns[i - 1].side === 1 })).filter(({ i }) => i % every === 0).map(({ x, long }) => ({ x, long: long || every > 1 }));
}
/** The row that stands in the middle of the paper. The first and the last leave no empty place. */
export const middleRow = (row: number, rows: number) => Math.max(Math.min(2, rows), Math.min(row, Math.max(rows - 1, Math.min(2, rows))));

const smooth = (t: number, from: number, to: number) => { const u = Math.max(0, Math.min(1, (t - from) / (to - from))); return u * u * (3 - 2 * u); };
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => { const made = document.createElement(tag); made.className = css; if (words) made.textContent = words; return made; };

export function lookPage(host: LookHost) {
  const { game, kind, turns, cost, words, past } = host, face = kind === 'after' ? 'after' : 'match', all = turns.length, rows = turns.at(-1)?.move ?? 0;
  const tray = !past && game.matches('[data-plain][data-log]'), phone = !!host.phone && !tray;
  const set = tray ? { ...WINDOW, wide: kind === 'after' ? 718 : 560, tall: 364 } : !phone ? WINDOW : past ? PHONE : PLAYED;
  const [cx, cy] = kind === 'after' ? AT.after : set.plate, land = game.dataset.land ?? 'flame', outcome = (game.querySelector<HTMLElement>('.play-result')?.dataset.outcome ?? 'win') as Outcome;
  const page = node('dialog', `after-look after-look-${face}${past ? ' after-look-past' : ''}`), canvas = node('canvas', 'after-look-art'), title = node('h3', 'after-look-title', words.title), slide = node('input', 'after-look-slide');
  const less = node('i', 'after-look-less'), more = node('i', 'after-look-more'), play = node('button', 'after-look-play', words.play), moves = node('button', 'after-look-moves', words.moves), shut = node('button', 'after-look-shut');
  canvas.width = set.wide; canvas.height = set.tall; page.toggleAttribute('data-phone', phone); canvas.toggleAttribute('data-phone', phone); canvas.ariaHidden = less.ariaHidden = more.ariaHidden = 'true'; title.id = 'after-look-title'; page.setAttribute('aria-labelledby', title.id);
  for (const button of [play, moves, shut]) button.type = 'button'; shut.setAttribute('aria-label', words.close); moves.setAttribute('aria-pressed', 'false');
  Object.assign(slide, { type: 'range', min: '0', max: String(all), step: '1' }); slide.setAttribute('aria-label', words.title);
  page.append(canvas, title, ...kind === 'after' ? [moves] : [], shut, slide, less, more, play);
  const placement = tray ? onTray(game, page, canvas) : undefined;
  let index = seatOf(host.from), list = kind !== 'after', pressed = '', row = 0, began = 0, closing = 0, asked = 0, gone = false;
  /** The seat of a step of the record: a card and the move after it have one. */
  function seatOf(step = Infinity): number { const at = turns.findIndex(turn => turn.step >= step); return at < 0 ? all : at + 1; }
  const stepOf = (at: number) => at ? turns[at - 1].step : 0, moveOf = (at: number) => at ? turns[at - 1].move : 1, may = () => index < all ? !!host.play : !!past?.hide, isCost = () => !!cost && index === seatOf(cost.step);
  /** The first line of a past match is its name: the move of the board stands in the middle, and only the last one stands below. */
  const seen = (move: number) => past ? Math.max(1, Math.min(move, rows - 1)) : middleRow(move, rows);
  row = seen(moveOf(index));

  const get = (name: string) => picture(name, draw), pen = canvas.getContext('2d')!;
  // The review dialog keeps the zoom and touch rectangles of its own
  // layout. Its drawing uses the court's pitch expressed inside that zoom.
  let releaseCourt: (() => void) | undefined;
  function fitReview(): void {
    if ((kind !== 'match' && !phone) || tray || past || !game.hasAttribute('data-sword')) return;
    // The browser bars can change the zoom of the dialog while the
    // board keeps the same width and pixel pitch.
    let pixel = 0, x = 0, y = 0;
    const fit = () => {
      const box = page.getBoundingClientRect(), match = game.getBoundingClientRect(), zoom = box.width / set.wide;
      if (!zoom || !pixel || gone) return;
      placeLayer(canvas, {
        dot: 1, pixel: pixel / zoom, left: 0, top: 0,
        x: (x + match.left - box.left) / zoom, y: (y + match.top - box.top) / zoom,
      }, 0, 0, set.wide, set.tall);
      if (skyWatch) fitDecree();
      else draw();
    };
    const stop = watchCourt(game, (pitch, left, bottom) => {
      pixel = pitch; x = left; y = bottom; fit();
    });
    // On height-only changes the board moves without a resize event
    // of its own. Read the final placement after the layout pass.
    let settled = 0;
    const reflow = () => {
      fit();
      window.clearTimeout(settled);
      settled = window.setTimeout(fit, 250);
    };
    window.addEventListener('resize', reflow);
    releaseCourt = () => { window.clearTimeout(settled); window.removeEventListener('resize', reflow); stop(); };
  }
  /** The plate, its way, its cuts and its gem (moves-slider/paint.py, `slider`). */
  function slider(x: number, y: number): void {
    const put = (name: string, dx: number, dy: number) => { const image = get(name); if (image) pen.drawImage(image, x + dx, y + dy); }, k = seat(index, all);
    put('ends/slider', -251, -37);
    for (const [on, side, name] of [[index > 0, -1, 'less'], [index < all, 1, 'more']] as const) if (on) { const image = get('ends/slider-on'); if (image) { pen.save(); pen.translate(x, y + (pressed === name ? 1 : 0)); if (side < 0) pen.scale(-1, 1); pen.drawImage(image, 212, -14); pen.restore(); } }
    ['#ffe894', '#ffce57', '#ffb32c', '#ff9d20', '#f08514', '#d56211', '#9d330c'].forEach((ink, j) => { pen.fillStyle = ink; inkBox(pen, x - HALF, y + 7 + j, k + HALF + 1, 1); });
    for (const { x: at, long } of cutsOf(turns)) { const h = long ? 8 : 4; pen.fillStyle = '#070917'; inkBox(pen, x + at - 1, y + 20, 3, h); pen.fillStyle = at <= k ? '#dfbf8f' : '#a2acc9'; inkBox(pen, x + at - (long ? 1 : 0), y + 20, long ? 2 : 1, h); }
    if (isReady()) {
      const said = index ? `Move ${turns[index - 1].move} / ${rows}` : 'Start';
      print(pen, said, { face: 'strong', size: 20, tone: 'silver', x, y: y - 16 });
      if (host.friend) { const wide = Math.ceil(widthOf(said, 20, 'strong') / 2) + 14, room = 176 - wide, { size } = fit(host.friend, 18, room, 1, 'strong'); if (widthOf(host.friend, size, 'strong') <= room) { pen.fillStyle = '#171a30'; inkBox(pen, x - 180, y - 28, 178 - wide, 21); print(pen, host.friend, { face: 'strong', size, tone: 'silver', x: x - 126, y: y - 16 }); } }
    }
    put('ends/slider-gem', k - 18, 10 - 18); if (slide.matches(':focus-visible')) ring(x + k, y + 10); if (cost) put('ends/slider-tab', seat(seatOf(cost.step) - 1, all) - 8, 25);
  }
  /** Four bright corners round the gem while the keyboard holds it. */
  function ring(x: number, y: number): void { pen.fillStyle = '#ffe7a8'; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let k = 6; k < 17; k++) inkBox(pen, x + sx * k, y + sy * (23 - k), 1, 2); }
  /** Three pairs of moves on the sheet that slides behind the rolled ends. `x` is the way from the scroll's own place. */
  function sheet(to: CanvasRenderingContext2D, dx: number, dy: number): void {
    const scale = phone && kind === 'after' ? sky?.scale ?? 1 : 1;
    const high = Math.max(14, Math.min(20, Math.floor(PAPER.pitch * scale) - 4));
    const [wx, wy, ww, wh] = PAPER.window; to.save(); to.beginPath(); to.rect(wx + dx, wy + dy, ww, wh); to.clip(); to.translate(dx, dy);
    to.fillStyle = '#cd9969'; inkBox(to, 410, 24, 1, 100);
    for (let number = Math.max(1, Math.floor(row) - 2); number <= Math.min(rows, Math.ceil(row) + 2); number++) {
      const y = PAPER.row + Math.round((number - row) * PAPER.pitch); if (y < -10 || y > 145) continue;
      if (number < rows) { to.fillStyle = '#dab286'; inkBox(to, 195, y + 18, 393, 1); to.fillStyle = '#fff1ca'; inkBox(to, 195, y + 19, 393, 1); }
      const first = turns.findIndex(turn => turn.move === number), known = first < index; if (isReady()) print(to, `${number}.`, { face: 'strong', size: high, tone: known ? '#79442e' : '#937053', x: 224, y, anchor: 1 });
      for (let at = first; at >= 0 && at < all && turns[at].move === number; at++) {
        const { side, text } = turns[at], x = PAPER.columns[side], now = at + 1 === index;
        if (now) { tag(to, x - 16, y); }
        // A long move stands in two small lines.
        if (isReady()) { const one = fit(text, high, PAPER.room - 4, 1, 'strong', 14), set = widthOf(text, one.size, 'strong') > PAPER.room - 4 ? fit(text, 14, PAPER.room - 4, 2, 'strong') : one; print(to, set.lines, { face: 'strong', size: set.size, step: 14 / scale, tone: at < index ? 'ink' : '#886850', x: x + 4, y: y - (7 / scale) * (set.lines.length - 1), anchor: 0 }); }
      }
    }
    to.restore(); if (past && isReady()) {
      to.save(); to.translate(dx, dy); const image = get('ends/paper-open'); if (image) to.drawImage(image, 38, 24, 399, 32, 190, 21, 399, 32);
      const day = Math.max(359, 196 + widthOf(past.name, 24) + 12); write(to, past.name, { size: 24, tone: '#2b1825', x: 196, y: 36, anchor: 0 }); write(to, past.day, { size: fit(past.day, 20, 587 - widthOf(past.result, 20) - 10 - day).size, tone: '#79442e', x: day, y: 36, anchor: 0 }); write(to, past.result, { size: 20, tone: past.tone, x: 587, y: 36, anchor: 1 });
      to.fillStyle = '#dab286'; to.fillRect(195, 54, 393, 1); to.fillStyle = '#fff1ca'; to.fillRect(195, 55, 393, 1); to.restore();
    }
  }
  /** The gold tag of the move that the board shows. */
  function tag(to: CanvasRenderingContext2D, x: number, y: number): void {
    for (let v = -15; v <= 15; v++) { const from = x + Math.round(Math.abs(v) * 10 / 15); to.fillStyle = '#ab5422'; inkBox(to, from, y + v, x + 170 - from + 1, 1); if (Math.abs(v) < 15) { to.fillStyle = v === -14 ? '#fff29a' : '#ffbe4e'; inkBox(to, from + 1, y + v, x + 170 - from - 1, 1); } }
    for (const [r, ink] of [[4, '#80311e'], [2, '#ec4216']] as const) { to.fillStyle = ink; for (let v = -r; v <= r; v++) inkBox(to, x + 10 - (r - Math.abs(v)), y + v, 2 * (r - Math.abs(v)) + 1, 1); }
  }
  const [left, top, broad, deep] = set.paper, whole = document.createElement('canvas'); whole.width = broad; whole.height = deep;
  /** The paper of the match, wound up by `travel` dots at each end (scroll-slider/motion.py, `wind`). */
  function paper(travel: number, up: number): void {
    const image = get('ends/paper-open'); if (!image) return; const to = whole.getContext('2d')!; to.clearRect(0, 0, broad, deep);
    if (!phone) to.drawImage(image, 0, 0);
    // The paper of the phone is 16 dots shorter and four rows higher: both come out of its even middle.
    else for (const [from, at] of [[0, 0], [254, 238]] as const) { to.drawImage(image, from, 0, 238, 40, at, 0, 238, 40); for (let y = 40; y < deep - 40; y += 10) { const h = Math.min(10, deep - 40 - y); to.drawImage(image, from, 40, 238, h, at, y, 238, h); } to.drawImage(image, from, 113, 238, 40, at, deep - 40, 238, 40); }
    const dx = set.sheet[0] - PAPER.x, dy = set.sheet[1] - PAPER.y;
    const open = !travel && gridOf(canvas);
    if (!open) sheet(to, dx, dy);
    to.fillStyle = '#2b1721'; for (let k = 0; k < 7; k++) for (const s of [-1, 1]) to.fillRect(600 + dx + s * k - 1, 70 + dy + k - 1, 3, 3);
    const extra = Math.round(Math.sqrt(110 + .47 * travel) - Math.sqrt(110)), end = travel ? 30 + extra : 30, wide = Math.max(2 * end, broad - 2 * travel), x = left + Math.floor((broad - wide) / 2), y = top - up;
    const part = (from: number, w: number, at: number, shade: boolean) => { if (w <= 0) return; if (shade) { pen.save(); pen.globalAlpha = .77; pen.filter = 'brightness(0)'; pen.drawImage(whole, from, 0, w, deep, x + at, y + set.shade, w, deep); pen.restore(); } else pen.drawImage(whole, from, 0, w, deep, x + at, y, w, deep); };
    for (const shade of [true, false]) {
      if (wide > 2 * end) part(travel + end, broad - 2 * travel - 2 * end, end, shade);
      part(0, 14, 0, shade); for (let j = 0; j < extra; j++) part(13, 1, 14 + j, shade); part(14, 16, 14 + extra, shade);
      part(broad - 30, 16, wide - end, shade); for (let j = 0; j < extra; j++) part(broad - 14, 1, wide - end + 16 + j, shade); part(broad - 14, 14, wide - 14, shade);
    }
    if (open) {
      pen.save();
      pen.translate(x, y);
      sheet(pen, dx, dy);
      pen.restore();
    }
  }
  /** After the match: the decree with the hourglass, and what happened at this moment. */
  function decree(): void {
    drawTop(pen, land, 'win', get, 'ends/look-back'); if (!isReady()) return;
    const cross = () => { pen.fillStyle = '#2b1721'; for (let k = -8; k <= 8; k++) for (const s of [-1, 1]) pen.fillRect(616 + s * k - 1, 39 + k - 1, 3, 3); }; cross();
    if (list) { sheet(pen, 20, 5); return; }
    write(pen, words.title, { face: 'strong', size: 27, tone: 'ink', x: 226, y: 39, anchor: 0 }); const by = write(pen, words.moves, { face: 'strong', size: 18, tone: 'ink', x: 582, y: 38 + (pressed === 'moves' ? 1 : 0), anchor: 1 });
    pen.fillStyle = '#946954'; pen.fillRect(by.x, 51, 582 - by.x, 1); pen.fillStyle = '#ba9c79'; pen.fillRect(226, 59, 401, 1);
    const said = host.say(stepOf(index)), dear = isCost() ? cost!.line : '', lines = fit(said, 20, 404, dear ? 1 : 2, 'strong', 15);
    write(pen, lines.lines, { face: 'strong', size: lines.size, tone: 'ink', x: 226, y: 77, anchor: 0, step: 27 }); if (dear) write(pen, dear, { face: 'strong', size: fit(dear, 20, 404, 1, 'strong').size, tone: 'red', x: 226, y: 106, anchor: 0 });
  }
  /** After a match on a phone (look-phone.ts). */
  let sky: { y: number; scale: number } | undefined;
  function fitDecree(): void {
    const board = game.querySelector('.play-board')?.getBoundingClientRect(), box = canvas.getBoundingClientRect();
    if (!board || !box.height) return;
    const dot = box.height / PHONE.tall, top = (game.getBoundingClientRect().top - box.top) / dot;
    const room = (board.top + board.width * .025 - box.top) / dot - top;
    // Keep the 211 rows of paper and its two real buttons above the pieces.
    const scale = Math.min(1, (room - 6) / 211);
    sky = top + room < 298 ? { y: Math.round(top + (room - 211 * scale) / 2 - 87 * scale), scale } : undefined;
    for (const button of [moves, shut]) button.style.top = sky ? `${Math.round(sky.y + 87 * scale)}px` : '';
    draw();
  }
  const skyWatch = phone && kind === 'after' ? new ResizeObserver(fitDecree) : undefined;
  skyWatch?.observe(game);
  function afterPhone(): void {
    const { half } = PLATE;
    drawLookPhone(pen, { land, get, sky, words, pressed, said: host.say(stepOf(index)), dear: isCost() ? cost!.line : undefined, costs: !!cost, rows: list ? () => sheet(pen, -99, 118) : undefined, gem: seat(index, all, half), cuts: cutsOf(turns, half), tab: cost && seat(seatOf(cost.step) - 1, all, half),
      count: index ? `Move ${turns[index - 1].move} / ${rows}` : 'Start', less: index > 0, more: index < all, held: slide.matches(':focus-visible'), friend: host.friend, bare: may() });
  }
  function draw(): void {
    if (gone) return; clearLayer(pen); if (kind === 'after' && phone) { afterPhone(); return; }
    if (tray) {
      const mid = set.wide / 2, down = may() && pressed === 'play' ? 3 : 0;
      if (kind === 'after') decree();
      else { pen.save(); pen.translate(mid - WINDOW.dark, 3); paper(0, 0); pen.restore(); }
      pen.save(); pen.translate(mid - 359, -573);
      if (kind === 'after') drawBottom(pen, land, outcome, get, may(), down);
      else {
        const blade = get(may() ? down ? 'sword-down' : 'sword' : host.play ? 'sword-covered' : 'sword-cold');
        if (blade) pen.drawImage(blade, 110, 832 + down);
      }
      if (may()) call(398, down);
      pen.restore(); slider(mid, 212); return;
    }
    if (kind === 'after') { const bare = may(), down = pressed === 'play' ? 3 : 0; decree(); drawBottom(pen, land, outcome, get, bare, down); slider(cx, cy); if (bare) call(398, down); return; }
    if (past) { drawPast(past); return; }
    if (phone) { drawPlayed(); return; }
    // The film of the scroll: sixty steps in a second, 56 to open. It closes the same way.
    const t = closing ? Math.max(0, 56 - (performance.now() - closing) / BEAT) : Math.min(56, (performance.now() - began) / BEAT), shift = Math.round(84 * (1 - smooth(t, 20, 40))), curl = Math.round(212 * smooth(t, 5, 31));
    const chains = get('chains'); if (chains) pen.drawImage(chains, 208, 713);
    if (t < 41) { const scroll = get('scroll'), left = Math.round(7 * smooth(t, 24, 33)); if (scroll) { const w = Math.max(60, scroll.width - 2 * curl), h = scroll.height - left, x = 448 - Math.floor(w / 2); pen.drawImage(scroll, 0, 0, w / 2, h, x, 742 + left, w / 2, h); pen.drawImage(scroll, scroll.width - w / 2, 0, w / 2, h, x + w / 2, 742 + left, w / 2, h); } }
    if (shift < 84) { pen.save(); pen.beginPath(); pen.rect(190, 744 + shift, 520, 88 - shift); pen.clip(); slider(cx, cy + shift); pen.restore(); }
    if (may()) { const down = pressed === 'play' ? 3 : 0, blade = get(down ? 'sword-down' : 'sword'); if (blade) pen.drawImage(blade, 204, 832 + down); call(493, down); } else { const image = get(host.play ? 'sword-covered' : 'sword-cold'); if (image) pen.drawImage(image, 204, 832); }
    const up = Math.round(153 * (1 - smooth(t, 14, 32))); if (up < 153) paper(Math.round(212 * (1 - smooth(t, 23, 56))), up);
    if (closing ? t > 0 : t < 56) ask(); else if (closing) finish();
  }
  /** The match on a phone. The film is that of the window; only the paper falls from behind the board, over your King, who goes as the paper covers him (look.css, `--look`). */
  function drawPlayed(): void {
    const t = closing ? Math.max(0, 56 - (performance.now() - closing) / BEAT) : Math.min(56, (performance.now() - began) / BEAT), shift = Math.round(84 * (1 - smooth(t, 20, 40))), [sx, sy] = set.sword, cards = game.dataset.sword === 'hand', link = get('chain');
    const foot = cards ? 0 : Math.round(1006 - 190 * smooth(t, 24, 40)); chain(pen, link, 50, 816, foot); chain(pen, link, 514, 816, Math.min(foot, 893)); if (foot > 945) { pen.save(); pen.beginPath(); pen.rect(500, 945, 50, 80); pen.clip(); chain(pen, link, 514, 816, foot); pen.restore(); }
    const scroll = get('scroll'), curl = Math.round(212 * smooth(t, 5, 31)), low = Math.round(7 * smooth(t, 24, 33)); if (t < 41 && scroll && !cards) { const w = Math.max(60, scroll.width - 2 * curl), h = scroll.height - low, x = 291 - Math.floor(w / 2); pen.drawImage(scroll, 0, 0, w / 2, h, x, 992 + low, w / 2, h); pen.drawImage(scroll, scroll.width - w / 2, 0, w / 2, h, x + w / 2, 992 + low, w / 2, h); }
    if (shift < 84) { pen.save(); pen.beginPath(); pen.rect(cx - 258, cy - 41 + shift, 516, 88 - shift); pen.clip(); slider(cx, cy + shift); pen.restore(); }
    const down = may() && pressed === 'play' ? 3 : 0, blade = get(may() ? down ? 'sword-down' : 'sword' : host.play ? 'sword-covered' : 'sword-cold'); if (blade) pen.drawImage(blade, 204 + sx, 832 + sy + down); if (may()) call(493 + sx, sy + down);
    const up = Math.round(deep * (1 - smooth(t, 14, 32))), travel = Math.round((broad / 2 - 34) * (1 - smooth(t, 23, 56))); game.style.setProperty('--look', `${t < 56 ? up < deep - 24 ? broad / 2 - travel : 0 : 250}`);
    if (up < deep) { pen.save(); pen.beginPath(); pen.rect(0, 816, 585, 450); pen.clip(); for (const x of [left + 3, left + broad - 23]) if (t === 56) chain(pen, link, x, 816, top + 12); paper(travel, up); pen.restore(); }
    if (closing ? t > 0 : t < 56) ask(); else if (closing) finish();
  }
  /** The scroll from the shelf opens above its board, and the dark goes back with its two rolls (past-matches, film: 26 pictures, thirty in a second). It winds up again on the way out. */
  function drawPast({ dark }: NonNullable<LookHost['past']>): void {
    const t = closing ? Math.max(0, PULL - (performance.now() - closing) / BEAT) : Math.min(PULL, (performance.now() - began) / BEAT), [sx, sy] = set.sword, [mx, my] = set.menu;
    if (phone) for (const x of [left + 3, left + broad - 23]) chain(pen, get('chain'), x, 816, top + 12); else { const chains = get('chains'); if (chains) pen.drawImage(chains, 208, 713); }
    slider(cx, cy); if (may()) { const down = pressed === 'play' ? 3 : 0, blade = get(down ? 'sword-down' : 'sword'); if (blade) pen.drawImage(blade, 204 + sx, 832 + sy + down); call(493 + sx, sy + down); } else { const image = get('sword-covered'); if (image) pen.drawImage(image, 204 + sx, 832 + sy); }
    // The menu of the window hangs on a bar; a phone has only its stone.
    const menu = get(pressed === 'shut' ? 'menu-down' : 'menu'), bar = phone ? 13 : 0; if (menu) { pen.drawImage(menu, 0, bar, menu.width, menu.height - bar, mx - 26 - (phone ? 1 : 0), my - 39 + bar - (phone ? 1 : 0), menu.width, menu.height - bar); const low = pressed === 'shut' ? 2 : 0; pen.fillStyle = '#1a1c35'; pen.fillRect(mx - 16, my - 7 + low, 33, 15); pen.fillStyle = '#fff8e6'; for (let k = -9; k <= 9; k++) for (const s of [-1, 1]) { const w = Math.abs(k) < 9 ? 1 : 0; pen.fillRect(mx + k - w, my + low + k * s, 2 * w + 1, 1); } }
    if (dark && t < PULL) dusk(dark, smooth(t, 0, PULL - 2)); paper(Math.round((broad / 2 - 34) * (1 - smooth(t, 0, PULL))), 0);
    if (closing ? t > 0 : t < PULL) ask(); else if (closing) finish();
  }
  /** The dark room, open between the two rolls. */
  const night = document.createElement('canvas'); night.width = set.wide; night.height = set.tall;
  function dusk(dark: HTMLCanvasElement, open: number): void {
    const to = night.getContext('2d')!, soft = 31, { dark: from, wide } = set, left = from - (from + soft) * open, right = from + (wide - from + soft) * open; to.globalCompositeOperation = 'copy'; to.drawImage(dark, 0, 0); to.globalCompositeOperation = 'destination-out';
    if (open) for (let x = 0; x < wide; x++) { const k = Math.max(0, Math.min(1, Math.min(x + .5 - left, right - x - .5) / soft)); if (k) { to.fillStyle = `rgba(0, 0, 0, ${k * k * (3 - 2 * k)})`; to.fillRect(x, 0, 1, set.tall); } }
    pen.drawImage(night, 0, 0);
  }
  /** What the sword does: the match goes on from an earlier moment, and at its end it can leave the shelf, after a second press. A double tap is one press. */
  let hiding = false, missed = false, sure = 0; const word = () => index < all ? words.play : missed ? words.again : sure ? words.sure : words.hide;
  async function hide(): Promise<void> {
    if (hiding || sure && performance.now() - sure < 500) return; if (!sure) { sure = performance.now(); play.textContent = word(); past!.asks?.(); draw(); return; }
    hiding = true; try { await past!.hide!(); host.close(); } catch { missed = true; play.textContent = word(); draw(); } finally { hiding = false; }
  }
  /** `down`: from the middle line in the window. */
  const call = (x: number, down: number) => { if (isReady()) print(pen, word(), { ...phone && !past ? { face: 'bold', size: 28 } : { face: 'strong', size: phone ? 30 : 27 }, tone: index < all ? 'gold' : 'silver', x, y: 876 + down }); };
  const ask = () => { asked ||= requestAnimationFrame(() => { asked = 0; draw(); }); };

  /** The rows glide to their new place, so that you see where you went. */
  let from = row, moved = 0;
  function glide(): void { const goal = seen(moveOf(index)); if (reducedMotion() || Math.abs(goal - row) > 4) { row = goal; draw(); return; } from = row; moved = performance.now(); const step = () => { const u = Math.min(1, (performance.now() - moved) / 110); row = from + (goal - from) * u; draw(); if (u < 1 && !gone && moved) requestAnimationFrame(step); }; step(); }
  function seek(next: number): void {
    index = Math.max(0, Math.min(all, next)); sure = 0; missed = false; const step = stepOf(index), marks = host.show(step), dear = isCost();
    edge.cool = index === all && kind !== 'after' ? undefined : tone; lookInStone(marks && { ...marks, dear, cool: edge.cool?.() }); edge.ask?.();
    slide.value = String(index); slide.setAttribute('aria-valuetext', `${index ? `Move ${moveOf(index)} of ${rows}. ` : ''}${host.say(step)}${dear ? ` ${cost!.line}` : ''}`);
    game.toggleAttribute('data-look-past', kind !== 'after' && index < all); play.hidden = !may(); play.textContent = word(); less.toggleAttribute('data-off', !index); more.toggleAttribute('data-off', index === all); glide();
  }
  /** An earlier moment is a little cool. The end of a match keeps its own light. */
  const before = edge.cool, tone = () => index < all ? .58 : before?.() ?? 0;
  for (const change of ['focus', 'blur'] as const) slide.addEventListener(change, () => draw());
  slide.addEventListener('input', () => seek(slide.valueAsNumber));
  const hold = (part: HTMLElement, name: string, act: () => void) => { part.addEventListener('pointerdown', () => { pressed = name; draw(); }); for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) part.addEventListener(end, () => { if (pressed) { pressed = ''; draw(); } }); part.addEventListener('click', act); };
  hold(less, 'less', () => { seek(index - 1); slide.focus({ preventScroll: true }); }); hold(more, 'more', () => { seek(index + 1); slide.focus({ preventScroll: true }); });
  hold(play, 'play', () => { if (may()) { if (index < all) host.play!(stepOf(index)); else void hide(); } }); hold(moves, 'moves', () => { list = !list; moves.setAttribute('aria-pressed', String(list)); draw(); }); hold(shut, 'shut', () => { if (kind === 'after' && list) { list = false; moves.setAttribute('aria-pressed', 'false'); moves.focus({ preventScroll: true }); draw(); } else host.close(); });
  let quickly = false; const release = () => { lookInStone(undefined); game.removeAttribute('data-look-past'); game.removeAttribute('data-look-shelf'); edge.cool = before; edge.ask?.(); };
  function finish(): void {
    if (gone) return; gone = true; cancelAnimationFrame(asked); if (past) release(); const dark = past?.dark; if (!past || quickly || !dark || !closing) { canvas.remove(); if (game.dataset.look === face) delete game.dataset.look; game.style.removeProperty('--look'); if (past && !quickly) past.left(); return; }
    canvas.className = 'shelf-film'; canvas.popover = 'manual'; document.body.append(canvas); canvas.showPopover(); past.left({ dark, close: () => canvas.remove() });
  }
  return {
    page,
    /** After the page is in the document and open. */
    open(): void { game.dataset.look = face; if (past) game.dataset.lookShelf = ''; began = reducedMotion() ? -1e6 : performance.now(); fitReview(); void ready().then(draw, () => {}); seek(index); slide.focus({ preventScroll: true }); },
    /** The match has its board again. The scroll of the match winds back as it came, over a match that already goes on. */
    close(quick = false): void {
      // A past match goes back to the shelf at the moment that it shows.
      quickly = quick; pressed = ''; if (!past) { release(); index = all; }
      placement?.disconnect(); skyWatch?.disconnect(); releaseCourt?.();
      if (quick || tray || kind === 'after' || reducedMotion() || !game.isConnected) { finish(); return; }
      closing = performance.now();
      // Once outside the dialog, the game supplies the corner again.
      if (releaseCourt) { canvas.style.left = ''; canvas.style.top = ''; }
      game.append(canvas); draw();
    },
  };
}
