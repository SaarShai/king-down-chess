/**
 * The board of a clip becomes the player's own board: the same canvas, with squares over it that a finger, a mouse or the
 * keyboard can press. turn.ts asks the engine, draw.ts draws. A piece can be tapped or dragged. A wrong tap shows where
 * the piece can go; another legal move is played, and then the gold bar of the clips brings the start back.
 */
import { S, colorOf, typeOf, type Move } from '../../rules/engine';
import { pulse, sound } from '../play/fx';
import { sentence, squareLabel, stateDescriptions } from '../play/texts';
import { WIDTH, clipView, type Art, type Live } from './draw';
import { FILES, ME, WIPE } from './script';
import { Attempt } from './turn';

/** Nobody has tapped for this long: the next tap glows once. */
const IDLE = 6000;
export interface Place {
  id: string; art: Art; deathTouchReach?: boolean;
  /** The canvas in art pixels, and what brings it to the screen. */
  sheet: HTMLCanvasElement; show(): void;
  /** The reader wants no motion. */
  still: () => boolean;
  /** The wished move is done, and its effect has ended. */
  done(): void;
}
export interface Board { box: HTMLElement; /** Draw the time that has passed */ tick(ms: number): void; /** A move still plays, or a tap waits for its end */ busy(): boolean; /** The same board once more */ again(): void; /** The size of one art pixel */ fit(zoom: number): void; focus(): void; close(): void }

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
/** The sound of the match at the hit of this move. */
const soundOf = ({ power, swap, shove, captures, from, to }: Move, type: number) =>
  power === 'freeze' || power === 'giftring' || power === 'ward' ? 'ice' : power === 'burn' || power === 'firestarter' || power === 'firewall' || power === 'strike' ? 'fire'
  : power === 'flight' || power === 'skylift' || power === 'haste' ? 'wind' : power === 'sacrifice' || power === 'salvation' ? 'spirit' : power === 'curse' ? 'shadow' : power === 'quake' || power === 'leap' || power === 'march' ? 'mud'
  : shove ? 'shove' : swap ? 'swap' : !captures.length ? 'knock' : from === to ? 'shotHit' : type === S ? 'chain' : 'impact';

export function yourTurn({ id, deathTouchReach, art, sheet, show, still, done }: Place): Board {
  let attempt: Attempt, view: ReturnType<typeof clipView>, live: Live = {}, t = 0, touched = 0, glowed = false, over = 0, back = 0, wipe = 0, heard = 0, wait: ReturnType<typeof setTimeout> | undefined, queued: string[] = [], closed = false, scale = 1, edge = 0, fresh = true;
  const old = document.createElement('canvas'), box = node('div', 'turn-board'), grid = node('div', 'turn-squares'), say = node('p', 'turn-say'), cells = new Map<string, HTMLButtonElement>();
  grid.setAttribute('role', 'grid'); say.setAttribute('role', 'status'); old.width = sheet.width; old.height = sheet.height;

  /** What the board shows now becomes the old picture, which the gold bar takes away. */
  function keep(): void { old.getContext('2d')!.clearRect(0, 0, old.width, old.height); old.getContext('2d')!.drawImage(sheet, 0, 0); wipe = still() ? 0 : t + WIPE; }
  function redraw(): void {
    box.toggleAttribute('data-wait', t < attempt.free && attempt.script.plays.every(p => !p.mine)); // the opponent moves first
    view.renderAt(t, still()); const k = 1 - (wipe - t) / WIPE;
    say.style.clipPath = fresh && t < wipe ? `inset(0 calc(100% - ${Math.max(0, k * (WIDTH + 8) * scale - edge)}px) 0 0)` : ''; // the bar brings the words too, and takes the old ones of the clip
    if (t < wipe) { const g = sheet.getContext('2d')!, x = Math.round(k * (WIDTH + 8)) - 8, X = Math.max(0, x + 7); if (X < WIDTH) g.drawImage(old, X, 0, WIDTH - X, old.height, X, 0, WIDTH - X, old.height); for (const [at, w, ink] of [[x, 2, '#ffd768'], [x + 2, 3, '#fff6e2'], [x + 5, 2, '#ffd768']] as const) { g.fillStyle = ink; g.fillRect(at, 0, w, old.height); } }
    show();
  }
  /** The script has changed: a new view of it, and new names for the squares. */
  function renew(): void {
    view = clipView(sheet, attempt.script, art, { live });
    const { script } = attempt, m = script.marks.at(-1), now = m && m.to === script.clip.ms ? m : undefined, pos = script.end, states = stateDescriptions(script.rules, pos);
    for (const b of cells.values()) {
      const sq = b.dataset.sq === undefined ? undefined : Number(b.dataset.sq); if (sq === undefined) { b.setAttribute('aria-pressed', String(!!now?.armed)); continue; }
      const can = now?.captures.includes(sq) ? ', can be captured' : now?.moves.includes(sq) || now?.sources.includes(sq) ? ', marked square' : '';
      b.setAttribute('aria-label', [squareLabel(pos, sq) + can, ...states.filter(s => s.squares.includes(sq)).map(s => s.line)].join('. ')); b.setAttribute('aria-selected', String(now?.selected === sq)); b.toggleAttribute('data-own', !!pos.board[sq] && colorOf(pos.board[sq]) === ME);
    }
  }
  function begin(): void {
    attempt = new Attempt(id, undefined, deathTouchReach); live = {}; glowed = false; over = back = 0; queued = []; box.removeAttribute('data-done');
    t = still() ? attempt.free : 0; if (wipe) wipe = WIPE; heard = t; touched = Math.max(t, attempt.free); renew();
  }
  const starts = () => { keep(); wipe = still() ? 0 : 1; fresh = true; begin(); redraw(); rest(); };
  /** Without motion nothing runs: the glow waits on a clock of its own, and then stays. */
  function rest(): void { clearTimeout(wait); if (still() && !over) wait = setTimeout(() => { if (closed || !still()) return; live.glow = { spot: attempt.next, at: t, stays: true }; redraw(); }, IDLE); }

  /** The wish is a safe square, and the opponent can capture the piece on this one: the reason that the move goes back. */
  const lost = () => { const { move, after } = attempt.script.plays.at(-1)!; return /^(free|hits|fork)\b/.test(attempt.turn.goal) && attempt.script.rules.legalMoves(after).some(m => m.captures.includes(move.to)); };
  const voice = (code: number) => sound('mark', { piece: typeOf(code), king: attempt.clip.kings?.[ME]?.king });
  function press(spot: string): void {
    if (closed || over || back) return;
    if (t < attempt.free) { queued.push(spot); return; } // the move before still plays, and quick fingers keep their order
    live.glow = undefined; glowed = false; touched = t;
    let answer = attempt.tap(spot, t);
    if (answer === 'none') { // it shows where the piece can go
      if (!attempt.chosen) answer = attempt.pick(spot, t);
      if (answer === 'none') { live.nudge = t; sound('tick', { volume: .5 }); }
    }
    if (answer === 'chosen') { const m = attempt.script.marks.at(-1)!; if (m.selected === undefined) sound('lift'); else voice(attempt.script.end.board[m.selected]); pulse('tick'); }
    if (answer === 'none' || answer === 'off') queued = [];
    renew(); const { aims } = attempt.turn;
    if (answer === 'done') { over = attempt.end(still()); if (aims) { live.aims = { from: attempt.script.plays.at(-1)!.move.to, on: aims, at: attempt.free }; over += 900; } }
    if (over) renew(); else if (answer === 'off') { const why = lost(); back = attempt.free + (why ? 1700 : 700); if (why) say.replaceChildren(node('b', '', 'Not safe.'), ' It can be captured.'); }
    if (still()) { t = Math.max(over, attempt.free); if (over) finish(); else if (back) { redraw(); clearTimeout(wait); wait = setTimeout(() => { if (!closed) reset(); }, 1900); return; } }
    redraw(); rest();
  }
  /** The start comes back with the piece chosen, so that all its squares show. */
  function reset(): void { say.replaceChildren(...words); keep(); wipe = still() ? 0 : 1; fresh = false; begin(); attempt.tap(attempt.next, t); renew(); redraw(); rest(); }
  function finish(): void {
    if (box.hasAttribute('data-done')) return; box.setAttribute('data-done', ''); clearTimeout(wait); pulse('success'); done();
    // The mark comes with the small sound of the piece that did it: the match has it when that piece is chosen.
    const { move, before, after } = attempt.script.plays.filter(p => p.mine).at(-1)!, who = [after.board[move.to], before.board[move.from]].find(c => c && colorOf(c) === ME); if (who) voice(who); else sound('ting');
    // The eye sees a mark, the ear hears the move.
    say.replaceChildren(node('span', 'turn-done', [...attempt.told.map(p => sentence(p.before, p.move)), attempt.script.ends[0]?.mate ? 'Checkmate.' : 'Done.'].join(' ')));
  }

  function tick(ms: number): void {
    t += ms; const move = attempt.script.plays.filter(p => t >= p.at).at(-1);
    for (const hit of view.hits) if (hit > heard && hit <= t && move) sound(soundOf(move.move, typeOf(move.before.board[move.move.from])));
    if (over && attempt.script.ends[0] && heard < attempt.script.ends[0].at + 420 && t >= attempt.script.ends[0].at + 420) { sound('mateImpact'); pulse('heavy'); }
    heard = t;
    if (over && t >= over) finish();
    if (back && t >= back) { reset(); return; }
    if (queued.length && t >= attempt.free) press(queued.shift()!);
    if (!over && !back && !glowed && t > Math.max(touched, attempt.free) + IDLE) { glowed = true; live.glow = { spot: attempt.next, at: t }; }
    redraw();
  }

  // ---- the squares, and the power or the card in the tray
  attempt = new Attempt(id, undefined, deathTouchReach); view = clipView(document.createElement('canvas'), attempt.script, art, { live });
  const { origin } = attempt.script, { board, trayTop } = view, first = attempt.turn.taps[0];
  let focused = '';
  const stop = (spot: string) => { for (const [s, b] of cells) if (b.dataset.sq !== undefined) b.tabIndex = s === spot ? 0 : -1; focused = spot; };
  for (let y = 0; y < board.ranks; y++) {
    const row = node('div'); row.setAttribute('role', 'row'); grid.append(row);
    for (let x = 0; x < FILES; x++) {
      const sq = origin + x + 8 * (board.ranks - 1 - y), spot = 'abcdefgh'[sq & 7] + ((sq >> 3) + 1), b = node('button'); b.type = 'button'; b.setAttribute('role', 'gridcell'); b.dataset.sq = String(sq); b.dataset.spot = spot; row.append(b); cells.set(spot, b);
      b.onfocus = () => stop(spot);
      b.onkeydown = e => {
        const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key]; if (!step) return;
        const next = cells.get(String.fromCharCode(spot.charCodeAt(0) + step[0]) + (Number(spot[1]) + step[1])); e.preventDefault(); next?.focus({ preventScroll: true });
      };
    }
  }
  box.append(grid);
  if (first.length > 2) { const b = node('button', 'turn-lead'); b.type = 'button'; b.dataset.spot = first; b.setAttribute('aria-label', attempt.clip.name); cells.set(first, b); box.prepend(b); if (first === 'power') b.dataset.round = ''; }
  say.append(node('b', '', 'Your turn.'), ` ${attempt.turn.say}`); box.append(say); const words = [...say.childNodes]; grid.setAttribute('aria-label', say.textContent!);
  stop(attempt.turn.taps.find(s => cells.get(s)?.dataset.sq !== undefined)!);

  // A tap is a click. A drag chooses its piece at once, and the square under the finger at its end is the second tap.
  let down: { spot: string; x: number; y: number; moved: boolean } | undefined, dragged = false;
  const under = (e: PointerEvent) => (document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-spot]'));
  box.addEventListener('pointerdown', e => { const spot = (e.target as HTMLElement).closest<HTMLElement>('[data-spot]')?.dataset.spot; dragged = false; down = spot && e.isPrimary && !e.button ? { spot, x: e.clientX, y: e.clientY, moved: false } : undefined; });
  box.addEventListener('pointermove', e => {
    if (!down || !down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 9) return;
    if (!down.moved) { if (!cells.get(down.spot)?.matches('[data-own], .turn-lead')) { down = undefined; return; } down.moved = dragged = true; box.setPointerCapture(e.pointerId); if (!attempt.holds(down.spot)) press(down.spot); }
    const { left, top, width } = box.getBoundingClientRect(), zoom = width / WIDTH; live.held = attempt.holds(down.spot) ? { spot: down.spot, x: (e.clientX - left) / zoom, y: (e.clientY - top) / zoom } : undefined; if (still()) redraw();
  });
  const drop = (e: PointerEvent, ok: boolean) => { const was = down; down = undefined; live.held = undefined; if (!was?.moved) return; const spot = ok ? under(e)?.dataset.spot : undefined; if (spot && spot !== was.spot) press(spot); else if (still()) redraw(); };
  box.addEventListener('pointerup', e => drop(e, true)); box.addEventListener('pointercancel', e => drop(e, false));
  box.addEventListener('click', e => { const spot = (e.target as HTMLElement).closest<HTMLElement>('[data-spot]')?.dataset.spot ?? 'tray'; if (!(dragged && e.detail)) press(spot); dragged = false; }); // the medal of a power that always works is no tool: a tap there shows the piece that moves

  starts();
  return {
    box, tick, busy: () => !closed && !box.hasAttribute('data-done') && (over > 0 || back > 0 || queued.length > 0 || t < attempt.free), focus: () => cells.get(focused)?.focus({ preventScroll: true }), close: () => { closed = true; clearTimeout(wait); box.remove(); },
    again: () => { say.replaceChildren(...words); starts(); },
    fit(zoom) {
      const px = (n: number) => `${n * zoom}px`; Object.assign(box.style, { width: px(WIDTH), height: px(sheet.height) }); Object.assign(grid.style, { left: px(board.x), top: px(board.y), width: px(FILES * board.size), height: px(board.ranks * board.size) });
      // The words stand after the medal, with its stones, or after the card.
      const lead = cells.get(first), medal = !!attempt.clip.kings?.[0], tool = first.length > 2 ? first : medal ? 'power' : '', [wide, high, gap] = tool === 'power' ? [58, 58, 26] : [50, 66, 14], [x, y] = tool ? view.controlAt(tool) : [0, 0]; if (first.length > 2) Object.assign(lead!.style, { left: px(x - wide / 2), top: px(y - high / 2), width: px(wide), height: px(high) });
      const start = tool ? x + wide / 2 + gap : 16; scale = zoom; edge = start * zoom; Object.assign(say.style, { fontSize: `${1.35 * Math.max(.78, zoom)}rem`, left: px(start), top: px(trayTop + 4), height: px(sheet.height - trayTop - 4) });
    },
  };
}
