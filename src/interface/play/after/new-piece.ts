import './new-piece.css';
import { imprint, sizeFor } from '../../../render/lands/imprint';
import { clockTimes } from '../clock-times';
import { drawClocks, drawSmallClocks } from '../../../render/lands/clocks';
import { PARTS, paperOn, picture, RAISED, THREE } from '../../../render/lands/sword';
import { LEFT, shortPaper } from '../../../render/lands/his-hand';
import { SHIFT, SHORT, TALL, WIDE } from '../../../render/lands/sword-phone';
import { reducedMotion } from '../fx';
import { requireNewPress } from '../help/press';
import { fit, isReady, ready, write } from '../page/letters';

/** CHOOSE THE NEW PIECE (Saar, 26 December: pc-1, B). The Pawn stands in a light on the last row, the board goes dark, and before it stand the pieces that he can become, in two rows with their names.
 * One canvas shows it, one dot is one dot of the sword (sword.ts), and above it stand real buttons. The light, the glow and the figures are baked from the painter's own drawing (rise.webp). */
type At = readonly [x: number, y: number];
/** Where each part lies in the picture. */
const CUTS: Readonly<Record<string, readonly [x: number, y: number, w: number, h: number]>> = {
  light: [0, 0, 233, 175], 'glow-0': [233, 0, 157, 145], 'glow-1': [390, 0, 157, 145], 'glow-2': [547, 0, 157, 145],
  queen: [0, 175, 46, 68], 'queen-w': [46, 175, 46, 68], 'queen-b': [92, 175, 46, 68], rook: [432, 175, 66, 66], 'rook-w': [498, 175, 66, 66], 'rook-b': [564, 175, 66, 66],
  bishop: [294, 175, 46, 67], 'bishop-w': [340, 175, 46, 67], 'bishop-b': [386, 175, 46, 67], knight: [138, 175, 52, 68], 'knight-w': [190, 175, 52, 68], 'knight-b': [242, 175, 52, 68],
  archer: [140, 243, 54, 65], 'archer-w': [194, 243, 54, 65], 'archer-b': [248, 243, 54, 65], beast: [650, 243, 68, 60], 'beast-w': [0, 309, 68, 60], 'beast-b': [68, 309, 68, 60],
  maester: [136, 309, 46, 54], 'maester-w': [182, 309, 46, 54], 'maester-b': [228, 309, 46, 54], guard: [500, 243, 50, 62], 'guard-w': [550, 243, 50, 62], 'guard-b': [600, 243, 50, 62],
  paladin: [630, 175, 70, 66], 'paladin-w': [0, 243, 70, 66], 'paladin-b': [70, 243, 70, 66], ogre: [302, 243, 66, 63], 'ogre-w': [368, 243, 66, 63], 'ogre-b': [434, 243, 66, 63],
  'pawn-w': [274, 309, 64, 52], 'pawn-b': [338, 309, 64, 52],
};
/** The feet of the figures: two rows, the upper one with one more. An even number stands like steps. */
export function placesOf(n: number, phone: boolean): At[] {
  const [cx, cy] = phone ? [300, 736] : [359, 553], step = phone ? 108 : 119, rows = [Math.ceil(n / 2), Math.floor(n / 2)];
  return rows.flatMap((count, i) => Array.from({ length: count }, (_, j) => [cx + Math.round((j - (count - 1) / 2) * step) + (n % 2 || count < 2 ? 0 : i ? 24 : -24), cy - (phone ? 120 : 125) * (1 - i) + (phone ? 0 : 20)] as const));
}
const sat = (n: number) => Math.max(0, Math.min(1, n)), smooth = (n: number) => { const u = sat(n); return u * u * (3 - 2 * u); };
/** The dark over the match: a little everywhere, more on the board, most behind the figures. `rim`: the left and the right end of the board at its first and its last line. */
function shade(wide: number, tall: number, rim: { top: number; foot: number; a: At; b: At }, places: readonly At[]): HTMLCanvasElement {
  const dark = document.createElement('canvas'); dark.width = wide; dark.height = tall; const pen = dark.getContext('2d')!, sheet = pen.createImageData(wide, tall), { data } = sheet;
  const across = places.map(([u]) => Float32Array.from({ length: wide }, (_, x) => Math.exp(-(((x - u) / 90) ** 2)))), up = places.map(([, v]) => Float32Array.from({ length: tall }, (_, y) => Math.exp(-(((y - v + 26) / 71) ** 2))));
  for (let y = 0; y < tall; y++) {
    const t = (y - rim.top) / (rim.foot - rim.top), left = rim.a[0] + (rim.b[0] - rim.a[0]) * t, right = rim.a[1] + (rim.b[1] - rim.a[1]) * t, inside = smooth((y - rim.top) / 14 + .5) * smooth((rim.foot - y) / 14 + .5);
    for (let x = 0; x < wide; x++) {
      let k = 0; if (inside) { const on = inside * smooth((x - left) / 14 + .5) * smooth((right - x) / 14 + .5); if (on) { let near = 0; for (let j = 0; j < places.length; j++) near = Math.max(near, across[j][x] * up[j][y]); k = on * (.44 + .35 * near); } }
      const at = (y * wide + x) * 4; data[at] = 16; data[at + 1] = 15; data[at + 2] = 36; data[at + 3] = Math.round((.145 + k) * 255);
    }
  }
  pen.putImageData(sheet, 0, 0); return dark;
}

export interface NewPieceHost {
  game: HTMLElement; /** The button of the square on the last row. */ square: HTMLElement; side: 'w' | 'b'; title: string; cancel: string; names: readonly string[]; /** Who has the focus first. */ first: number;
  /** The Pawn stands on the last row: from now on the light and he are drawn here. */ landed: Promise<unknown>; onLand(): void;
  onPick(n: number): void; onCancel(): void;
}
/** Start loading before the move. A missing or late drawing leaves the
 * ordinary named choices in charge for the entire question. */
export function readyNewPiece(): boolean {
  const sheet = picture('rise', () => {}), paper = picture('scroll', () => {});
  return !!sheet && !!paper;
}
// The timed scroll in Sword.scroll starts higher and has a separate row above the question.
export function promotionRows(phone: boolean, top = 719 + (phone ? SHIFT.scroll[1] + 20 : 0)) {
  return { top, clock: top + 46, divider: top + 65, question: top + 92, height: THREE };
}
/** The sword can move, change between phone and window, or leave altogether
 * when a short landscape screen puts the controls beside the board. */
function layoutOf(game: HTMLElement, count: number) {
  const sword = game.querySelector<HTMLCanvasElement>('.kd-sword:not(.kd-clocks)'), frame = sword?.getBoundingClientRect();
  const board = !frame && game.querySelector('.play-grid')?.getBoundingClientRect();
  // A scaled window can also have 585 backing columns. Its art still uses the window grid.
  const phone = !!board || (game.dataset.fit ? game.dataset.fit === 'phone' : sword?.width === WIDE);
  const hand = game.dataset.sword === 'hand', half = phone ? 54 : 58;
  let [wide, tall] = phone ? [WIDE, TALL] : [718, 937];
  let dot = frame?.width ? frame.width / wide : parseFloat(game.style.getPropertyValue('--s-dot')) || 1;
  let left = frame?.left ?? 0, top = frame?.top ?? 0, offset = 0;
  if (board) {
    // Without the sword, centre both rows and the paper on the visible board.
    // Extend the shade to both edges even when the board has a finer dot.
    const box = game.getBoundingClientRect(), one = parseFloat(getComputedStyle(game).getPropertyValue('--one'));
    dot = Math.min(one || board.width / WIDE, box.width / WIDE, box.height / 480);
    offset = Math.max(0, Math.ceil((board.width / dot - WIDE) / 2));
    wide += 2 * offset;
    left = Math.max(box.left, Math.min(box.right - wide * dot, board.left + (board.width - wide * dot) / 2));
    top = box.top + box.height / 2 - 736 * dot;
  }
  const places = placesOf(count, phone).map(([x, y]) => [x + offset, y] as const);
  const bothHands = hand && !!game.querySelector('.play-his-card'), open = !phone && bothHands;
  const task = phone && !hand && game.hasAttribute('data-tasked'), short = phone && hand;
  const [sx, sy] = board ? [46 + offset, 816] : short ? [SHORT.x, SHORT.y] : phone ? [PARTS.scroll[0] + SHIFT.scroll[0], PARTS.scroll[1] + SHIFT.scroll[1]] : [PARTS.scroll[0], PARTS.scroll[1] - (hand ? RAISED : 0)];
  // With only our own hand, the time stays visible on the anvil. Otherwise we cover the scroll.
  const clock = !task && (!hand || bothHands) ? game.querySelector(':scope > .play-clock') : null;
  const rows = !hand && clockTimes(clock) ? promotionRows(phone, board ? sy : undefined) : undefined, question = rows?.question ?? sy + 43;
  return { phone, half, wide, tall, dot, left, top, places, open, task, short, sx, sy, clock, rows, question };
}
export function newPiece(host: NewPieceHost): { element: HTMLElement; close(): void; timeChanged?(): void } {
  const element = document.createElement('dialog'), canvas = document.createElement('canvas'), title = document.createElement('h2'), pen = canvas.getContext('2d')!, files = host.names.map(name => name.toLowerCase());
  element.className = 'new-piece'; element.dataset.helpSheet = 'promotion'; title.id = 'new-piece-title'; title.textContent = host.title; element.setAttribute('aria-labelledby', title.id); canvas.ariaHidden = 'true';
  const key = (name: string, press: () => void) => {
    const made = document.createElement('button'); made.type = 'button'; made.textContent = name; made.addEventListener('click', press); return made;
  };
  let picked = -1, done = false, at = 0, landed = 0, chosen = 0, dark: HTMLCanvasElement | undefined; const began = performance.now();
  const keys = host.names.map((name, n) => key(name, () => pick(n))), away = key(host.cancel, () => leave(true));
  element.append(canvas, title, ...keys, away);
  let cell: DOMRect, foot: At, layout: ReturnType<typeof layoutOf>;
  function place(): void {
    layout = layoutOf(host.game, keys.length);
    const { left, top, dot, wide, tall, half, places, task, open, clock, short, sx, sy, question } = layout;
    if (canvas.width !== wide) canvas.width = wide;
    if (canvas.height !== tall) canvas.height = tall;
    canvas.style.boxShadow = '0 0 0 100vmax rgb(16 15 36 / .145)';
    Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${wide * dot}px`, height: `${tall * dot}px` });
    const position = (made: HTMLButtonElement, [x, y, w, h]: number[]) => {
      const height = Math.max(44, h * dot);
      Object.assign(made.style, { left: `${left + x * dot}px`, top: `${top + y * dot + (h * dot - height) / 2}px`, width: `${w * dot}px`, height: `${height}px` });
    };
    places.forEach(([x, y], n) => position(keys[n], [x - half, y - 80, 2 * half, 114]));
    position(away, task ? [182, 1030, 220, 66] : open ? [LEFT + 60, clock ? 35 : 30, 200, 44] : short ? [sx + 14, sy + 58, 310, 66] : [sx + 343, question - 33, 123, 66]);
    cell = host.square.getBoundingClientRect();
    foot = [Math.round((cell.x - left + cell.width / 2) / dot), Math.round((cell.y - top + cell.height * .84) / dot)];
    dark = undefined;
  }
  place();
  // Keep the same focused controls and the original landing and choice timers.
  const refit = () => { place(); again(); };
  const resize = new ResizeObserver(refit), replacement = new MutationObserver(refit);
  resize.observe(host.game); resize.observe(host.square);
  replacement.observe(host.game, { childList: true });
  const rim = () => {
    const { left, top, dot } = layout;
    const all = [...host.game.querySelectorAll<HTMLElement>('.play-square')].map(one => one.getBoundingClientRect()), start = Math.min(...all.map(r => r.top)), end = Math.max(...all.map(r => r.bottom)), first = all.filter(r => r.top - start < 4), last = all.filter(r => end - r.bottom < 4);
    return { top: (start - top) / dot, foot: (end - top) / dot, a: [(Math.min(...first.map(r => r.left)) - left) / dot, (Math.max(...first.map(r => r.right)) - left) / dot] as const, b: [(Math.min(...last.map(r => r.left)) - left) / dot, (Math.max(...last.map(r => r.right)) - left) / dot] as const };
  };
  function draw(now = performance.now()): void {
    at = 0; if (!element.isConnected) return;
    const { phone, half, wide, tall, dot, top, places, open, task, short, sx, sy, clock, rows, question } = layout;
    const still = reducedMotion(), sheet = picture('rise', again), paper = picture(task ? '/ui/lands/daily/phone/paper.webp' : 'scroll', again), enter = still ? 2 : (now - began) / 330, light = !landed ? 0 : still ? 1 : sat((now - landed) / 260), press = !chosen ? 0 : still ? 1 : sat((now - chosen) / 200), gone = !chosen || still ? 0 : sat((now - chosen - 200) / 120);
    if (!sheet || !paper) return; pen.clearRect(0, 0, wide, tall); dark ??= shade(wide, tall, rim(), places);
    const part = (name: string, x: number, y: number, k = 1) => { const [u, v, w, h] = CUTS[name]; pen.globalAlpha = k; pen.drawImage(sheet, u, v, w, h, x, y, w, h); pen.globalAlpha = 1; };
    pen.globalAlpha = Math.min(1, enter * 2) * (1 - gone); pen.drawImage(dark, 0, 0); pen.globalAlpha = 1;
    if (light) {
      const k = light * (1 - gone), [x, y] = foot, w = Math.round(cell.width / dot / 2) - 4, h = Math.round(cell.height / dot) - 8, edge = Math.round((cell.y - top) / dot) + 4;
      part('light', x - 116, y - 152, k); pen.globalAlpha = k;
      for (const [thick, ink] of [[6, '#37182c'], [3, '#ffa329'], [1, '#fff9bb']] as const) { pen.fillStyle = ink; const o = thick >> 1; for (const [cx, cy, sx, sy] of [[x - w, edge, 1, 1], [x + w, edge, -1, 1], [x - w, edge + h, 1, -1], [x + w, edge + h, -1, -1]] as const) { pen.fillRect(Math.min(cx, cx + sx * 12) - o, cy - o, 12 + thick, thick); pen.fillRect(cx - o, Math.min(cy, cy + sy * 12) - o, thick, 12 + thick); } }
      pen.globalAlpha = 1; const [, , pw, ph] = CUTS['pawn-w']; shadow(x, y, 17, 1 - gone); part(`pawn-${host.side}`, x - pw / 2, y - ph + 1, 1 - gone);
    }
    const seen = files.map((_, j) => smooth((enter - .069 * Math.abs(j - 3)) / .76) * (1 - gone)), order = [...files.keys()].sort((a, b) => Number(a === picked) - Number(b === picked));
    for (const j of order) if (seen[j]) part(`glow-${j % 3}`, places[j][0] - 78, footOf(j) - 111, seen[j] * (j === picked ? 1 : 1 - press * .45));
    for (const j of order) {
      const k = seen[j] * (j === picked ? 1 : 1 - press * .45); if (!k) continue; const name = files[j], [, , w, h] = CUTS[name], x = places[j][0], y = footOf(j); shadow(x, y, w < 57 ? 19 : 23, k); part(name, x - w / 2, y - h + 1, k);
      // Colour enters at the hem and reaches the crown.
      if (j === picked && press) { const [u, v] = CUTS[`${name}-${host.side}`], from = Math.round(h * (1 - press)); pen.drawImage(sheet, u, v + from, w, h - from, x - w / 2, y - h + 1 + from, w, h - from); }
      if (k > .65 && j !== picked) imprint(pen, host.names[j], x, y + 21, sizeFor(host.names[j], 18, 2 * half - 4), 'silver', .5);
    }
    const times = clockTimes(clock);
    if (!isReady()) void ready().then(again);
    else if (open) {
      const mid = LEFT + 160, divider = times ? 50 : 31;
      shortPaper(pen, paper, LEFT, 0, 320, times ? 76 : 61);
      if (times) drawSmallClocks(pen, mid, 14, { times, calm: true }, name => picture(name, again));
      words(host.names[picked] ?? host.title, mid, picked < 0 ? divider - 10 : divider + 1, 268, times ? 18 : 20);
      if (picked < 0) {
        pen.fillStyle = '#b9825c'; pen.fillRect(LEFT + 44, divider, 232, 1);
        words(host.cancel, mid, times ? 60 : 45, 200, 18, '#6d321e');
      }
    }
    else if (task) { pen.drawImage(paper, 48, 960); words(host.names[picked] ?? host.title, 292, picked < 0 ? 1008 : 1030, 412, 28); if (picked < 0) { pen.fillStyle = '#b9825c'; pen.fillRect(166, 1028, 252, 1); words(host.cancel, 292, 1056, 200, 24, '#6d321e'); } }
    else if (short) {
      // Grow upwards like Sword.short, keeping the hand and Cancel in place.
      const extra = times ? 24 : 0, mid = sx + SHORT.wide / 2;
      paperOn(pen, paper, sx, sy - extra, SHORT.tall + extra, SHORT.wide);
      if (times) drawSmallClocks(pen, mid, sy + 11, { times, calm: true }, name => picture(name, again));
      words(host.names[picked] ?? host.title, mid, sy + (times ? 41 : 37), 300, 22);
      pen.fillStyle = '#b9825c'; pen.fillRect(sx + 43, sy + (times ? 57 : 53), 252, 1);
      if (picked < 0) words(host.cancel, mid, sy + 74, 200, 20, '#6d321e');
    }
    else {
      // A three-line hint grows the paper upwards by 16 dots (Sword.scroll).
      const extra = !rows && host.game.hasAttribute('data-lettered') ? 16 : 0;
      paperOn(pen, paper, sx, rows?.top ?? sy - extra, rows?.height ?? paper.height + extra);
      if (rows && times) {
        drawClocks(pen, phone ? sx + 246 : 448, rows.clock, { times, calm: true }, name => picture(name, again));
        pen.fillStyle = '#c99d69'; pen.fillRect(sx + 41, rows.divider, 409, 1);
        pen.fillStyle = '#ffefba'; pen.fillRect(sx + 41, rows.divider + 1, 409, 1);
      }
      if (picked < 0) {
        words(host.title, sx + 186, question, 290, 24);
        pen.fillStyle = '#b9825c'; pen.fillRect(sx + 342, question - 16, 1, 33);
        words(host.cancel, sx + 401, question + 1, 110, 20, '#6d321e');
      } else words(host.names[picked], sx + 246, question, 400, 24);
    }
    if (!still && (enter < 1.2 || landed && light < 1 || chosen && gone < 1)) again();
  }
  const words = (text: string, x: number, y: number, room: number, size: number, tone: `#${string}` = '#2b1825') => { const made = fit(text, size, room); write(pen, made.lines, { face: 'bold', size: made.size, tone, x, y }); };
  const shadow = (x: number, y: number, w: number, k: number) => { for (const [h, r, dim] of [[5, w + 3, .22], [4, w, .4], [2, w - 3, .66]] as const) { pen.fillStyle = `rgb(33 12 31 / ${dim * k})`; for (let v = -h; v <= h; v++) { const n = Math.floor(r * Math.sqrt(1 - (v / (h + .5)) ** 2)); pen.fillRect(x - n, y + v, 2 * n + 1, 1); } } };
  const footOf = (j: number) => layout.places[j][1] + Math.round((1 - smooth(((reducedMotion() ? 2 : (performance.now() - began) / 330) - .069 * Math.abs(j - 3)) / .76)) * 12 + (j === picked && chosen ? (reducedMotion() ? 1 : sat((performance.now() - chosen) / 200)) * 19 : 0));
  function again(): void { at ||= requestAnimationFrame(draw); }
  let timer: ReturnType<typeof setTimeout> | undefined;
  function end(): void { resize.disconnect(); replacement.disconnect(); clearTimeout(timer); cancelAnimationFrame(at); element.close(); element.remove(); }
  function pick(n: number): void {
    if (done) return; done = true; picked = n; chosen = performance.now(); for (const one of [...keys, away]) one.disabled = true; again();
    // Only the painting waits. A quick turn can reach zero during the fade.
    timer = setTimeout(end, reducedMotion() ? 0 : 330);
    host.onPick(n);
  }
  function leave(tell: boolean): void { if (done) return; done = true; end(); if (tell) { host.square.focus({ preventScroll: true }); } host.onCancel(); }
  element.addEventListener('cancel', event => { event.preventDefault(); leave(true); });
  requireNewPress(element);
  // A drag from a piece to the background must not dismiss the question.
  let beside = false; const free = (event: Event) => event.target === element || event.target === canvas;
  element.addEventListener('pointerdown', event => { beside = free(event); }); element.addEventListener('click', event => { if (beside && free(event)) leave(true); });
  element.addEventListener('keydown', event => {
    const n = keys.indexOf(event.target as HTMLButtonElement), row = Math.ceil(keys.length / 2), next = { ArrowLeft: n - 1, ArrowRight: n + 1, ArrowUp: n - row, ArrowDown: n + row }[event.key]; if (n < 0 || next === undefined) return;
    event.preventDefault(); event.stopPropagation(); keys[(next + keys.length) % keys.length].focus();
  });
  document.body.append(element); element.showModal(); keys[host.first]?.focus({ preventScroll: true }); draw();
  void host.landed.then(() => { if (!element.isConnected || done) return; host.onLand(); landed = performance.now(); again(); });
  return { element, timeChanged: () => { if (layout.clock) again(); }, close: () => { if (!done) leave(false); else if (element.isConnected) end(); } };
}
