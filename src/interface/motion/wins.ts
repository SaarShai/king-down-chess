/**
 * The moments when a player was clever: the first exercises, a puzzle of the Daily or of Learn, and the end of a set.
 * The page has its result from the first frame. These show what earned it: the arrow, the crown, the seal. Any touch ends them.
 */
import { onDrama } from '../play/drama';
import { held, onTouch, pixel, poses, second, settle, still, unit, type MoveOptions, type Pose } from './play';
import { STEP } from './times';
import { comesUp, hop, LOCK, plateSinks } from './turn';
import { comesFrom } from './ways';
import './wins.css';

interface Point { x: number; y: number }
const middle = (part: Element): Point => { const { left, top, width, height } = part.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; };
const LANDS: readonly Pose[] = [{ y: -7 }, { y: -2 }, { y: 1 }, { y: 1 }];

/** Several motions one after another. A touch ends all of them, and nothing that waits starts any more. */
export function scene(host: () => Element = () => document.body) {
  let live = true;
  const nodes = new Set<HTMLElement>(), parts = new Set<Element>();
  const end = () => { if (!live) return; live = false; forget(); for (const part of parts) settle(part); for (const node of nodes) node.remove(); };
  const forget = onTouch(end);
  const move = (part: Element, list: readonly Pose[], options: MoveOptions = {}) => { parts.add(part); poses(part, list, { beat: STEP, ...options, done: arrived => { if (arrived === false) end(); else if (live) options.done?.(); } }); };
  const put = (css: string, at: Point, wide: number, high = wide) => {
    const node = document.createElement('i'), u = unit();
    node.className = css; node.setAttribute('aria-hidden', 'true');
    Object.assign(node.style, { left: `${Math.round(at.x / u - wide / 2) * u}px`, top: `${Math.round(at.y / u - high / 2) * u}px`, width: `${wide * u}px`, height: `${high * u}px` });
    host().append(node); nodes.add(node); return node;
  };
  /** A drawn star flashes once. */
  const star = (at: Point, delay = 0) => { const node = put('motion-glint', at, 21); move(node, [{ cut: [7, 7, 7, 7], seen: true }, { seen: true }, { seen: true }, { cut: [4, 4, 4, 4], seen: true }], { delay, rest: true, done: () => node.remove() }); };
  /** Something flies in an arc from one place to another, and two sparks follow it. It stays where it lands: the caller takes it away. */
  const toss = (css: string, wide: number, high: number, from: Point, to: Point, up: number, steps: number, landed: (node: HTMLElement) => void) => {
    const u = unit(), node = put(css, to, wide, high), dx = (from.x - to.x) / u, dy = (from.y - to.y) / u;
    const path: Pose[] = Array.from({ length: steps }, (_, i) => { const k = (i + 1) / steps, left = 1 - k; return { x: Math.round(dx * left), y: Math.round(dy * left - up * Math.sin(Math.PI * k)) }; });
    [4, 3].forEach((size, i) => { const spark = put('motion-spark motion-trail', to, size); move(spark, path.map((_, at) => ({ ...path[Math.max(0, at - 1 - i)] })), { done: () => spark.remove() }); });
    move(node, path, { done: () => landed(node) });
    return node;
  };
  /** It is not there before its time. */
  const waits = (part: Element, steps: number, then: () => void) => { parts.add(part); held(part, Array.from({ length: steps }, () => ({ opacity: 0 })), { channel: 'waits', beat: STEP, done: arrived => { if (arrived === false) end(); else if (live) then(); } }); };
  const keep = (node: HTMLElement) => { nodes.add(node); };
  return { keep, move, put, star, toss, waits, end, live: () => live };
}
type Scene = ReturnType<typeof scene>;

/**
 * The first shot: the arrow of the picture flies once more, over the pawn that ducks. The Queen's crown jumps off, goes the
 * same way back and stays on the Archer's head until the next exercise.
 */
function shot(on: Scene, strip: Element): void {
  const [archer, pawn, queen] = [...strip.querySelectorAll<HTMLElement>(':scope > span')], u = unit();
  if (!archer?.offsetWidth || !queen) return;
  // They fly between the words and the drawing.
  const words = [...document.querySelectorAll<HTMLElement>('.task-paper :is(.task-goal, .task-line)')].map(line => line.getBoundingClientRect().bottom), room = (from: Point, most: number) => Math.max(8, Math.min(most, Math.floor((from.y - Math.max(0, ...words)) / u) - 5));
  const head = (disc: HTMLElement): Point => { const { left, top, width } = disc.getBoundingClientRect(); return { x: left + width / 2, y: top + u }; };
  on.move(archer, [{ x: -2 }, { x: -3 }, { x: -3 }, { x: 1 }], { done: () => {
    on.toss('motion-arrow', 9, 5, middle(archer), middle(queen), room(middle(archer), 30), 9, arrow => {
      arrow.remove(); on.star(middle(queen));
      on.move(queen, [{ x: 4 }, { x: 5, y: 1 }, { x: 3, y: 1 }, { x: 1 }]);
      on.toss('motion-crown-tiny', 13, 9, head(queen), head(archer), room(head(archer), 22), 13, crown => {
        on.move(archer, [{ y: 2 }, { y: 1 }]); on.move(crown, [{ y: 2 }, { y: -3 }, { y: -2 }, { y: 0 }]);
        on.star({ x: head(archer).x + 6 * u, y: head(archer).y - 2 * u }, 4 * STEP);
      });
      on.move(pawn, [{ y: 0 }, { y: 0 }, { y: 0 }, { y: 0 }, { y: 1 }, { y: 2 }, { y: 2 }, { y: 1 }]);
    });
    on.move(pawn, [{ y: 0 }, { y: 0 }, { y: 1 }, { y: 2 }, { y: 2 }, { y: 1 }]);
  } });
}
/** Three in a row: each captured piece jumps higher than the one before it. */
function row(on: Scene, strip: Element): void {
  [...strip.querySelectorAll<HTMLElement>(':scope > span')].forEach((disc, i) => {
    const up = 4 + 3 * i;
    on.move(disc, [{ y: 1 }, { y: -up + 2 }, { y: -up }, { y: -up }, { y: -up + 3 }, { y: 1 }, { y: 1 }], { delay: (2 + 4 * i) * STEP, rest: true, done: () => on.star(middle(disc)) });
  });
}
/** A solved puzzle: its seal flies from the square of the last move to its place in the strip, and the strip is stamped with it. */
function seal(on: Scene, screen: HTMLElement, goal: HTMLElement): void {
  const square = screen.querySelector(`.play-square[data-square="${last}"]`), from = middle(square ?? screen), place = goal.offsetHeight > 4 * unit();
  // Until it lands the strip shows the ring that it had.
  const ring = place ? goal.cloneNode(true) as HTMLElement : undefined;
  if (ring) {
    ring.dataset.status = 'current'; delete ring.dataset.fresh; delete goal.dataset.fresh;
    const { left, top, width, height } = goal.getBoundingClientRect();
    Object.assign(ring.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, margin: '0' }); ring.setAttribute('aria-hidden', 'true');
    goal.after(ring);
  }
  on.waits(goal, 14, () => {}); if (ring) on.keep(ring);
  const flying = on.toss('motion-seal', 14, 14, from, middle(goal), 26, 14, node => {
    node.remove(); ring?.remove();
    on.move(goal, [{ y: 2 }, { y: 2 }, { y: -2 }, { y: -1 }]); on.star(middle(goal));
    for (const other of goal.parentElement?.children ?? []) if (other !== goal) on.move(other, [{ y: 1 }, { y: 1 }], { channel: 'knock' });
  });
  if (goal.dataset.status === 'won-retry') flying.dataset.retry = '';
}

let last = 0, now: Scene | undefined;
onDrama('moveCommitted', ({ to }) => { last = to; });
for (const gone of ['matchStart', 'matchLeft'] as const) onDrama(gone, () => { now?.end(); now = undefined; });
/** The page writes its result in the same task as the event, and its paper then finds the size of its letters in a few microtasks (play/task.ts, fitPaper): this runs after them and before anything is drawn. */
const written = async (): Promise<void> => { for (let i = 0; i < 16; i++) await 0; };
onDrama('matchEnd', ({ result }) => { if (result === 'win' && !second() && pixel() && !still()) void written().then(() => {
  const screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]');
  if (!screen) return;
  now?.end(); const on = now = scene();
  plateSinks(screen, true, true);
  const strip = screen.querySelector('.first-chain'), goal = screen.querySelector<HTMLElement>('.task-goal');
  if (goal?.textContent) hop(goal, goal, undefined, '#a8641c', getComputedStyle(goal).color); // on paper the light is dark
  if (strip) {
    if (strip.matches('.first-flight')) shot(on, strip); else row(on, strip);
  } else {
    const step = document.querySelector<HTMLElement>('.kd-daily-hud .kd-gauntlet-seal[data-fresh]') ?? document.querySelector<HTMLElement>('.kd-learn-hud .kd-learn-trail > [data-fresh]');
    if (step) seal(on, screen, step);
  }
  const next = screen.querySelector<HTMLElement>('.first-actions > .table-primary, .kd-daily-next-puzzle');
  if (next) comesUp(next, [{ y: 90 }, ...LOCK], (strip ? 14 : 10) * STEP);
}); });

/** The set of the day is finished: the sheet comes out of the last seal, the three seals are stamped one by one, and the days in a row jump. */
export function setFinished(sheet: HTMLElement): void {
  if (second() || !pixel() || still()) return;
  queueMicrotask(() => {
    const frame = sheet.closest<HTMLDialogElement>('dialog'), from = [...document.querySelectorAll<HTMLElement>('.kd-daily-hud .kd-gauntlet-seal')].at(-1);
    if (!frame?.open) return;
    now?.end(); const on = now = scene(() => frame), way = from ? comesFrom(sheet, from) : 0;
    if (way) held(frame, Array.from({ length: way }, () => ({ opacity: 0 })), { part: '::after', channel: 'way', beat: STEP });
    const seals = [...sheet.querySelectorAll<HTMLElement>('.kd-daily-big-seal > .kd-gauntlet-seal')], start = way + 3;
    seals.forEach((disc, i) => {
      on.waits(disc, start + 7 * i, () => {
        on.move(disc, LANDS, { done: () => on.star(middle(disc)) });
        on.move(sheet, [{ y: 0 }, { y: 0 }, { y: 1 }, { y: 1 }], { channel: 'knock' });
      });
    });
    const streak = sheet.querySelector<HTMLElement>('.kd-gauntlet-streak'), after = start + 7 * seals.length + 2;
    if (streak) on.move(streak, [{ y: 2 }, { y: -5 }, { y: -7 }, { y: -6 }, { y: -3 }, { y: 1 }, { y: 1 }], { delay: after * STEP, rest: true, done: () => { const { left, y, height } = streak.getBoundingClientRect(); on.star({ x: left - 4 * unit(), y: y + height / 2 }); } });
  });
}

/** The map of Learn, back from a lesson that is solved now: its stamp comes down, and a star goes from there to the next lesson, which jumps open. */
export function roadOpens(map: HTMLElement, stamp: Element | null | undefined, next: HTMLElement | null): void {
  queueMicrotask(() => {
    if (!map.isConnected) return;
    now?.end(); const on = now = scene(() => map.closest('dialog') ?? document.body), wait = 10; // the window of the page is open by then
    const open = (from?: Element) => {
      if (!next) return;
      const jump = () => on.move(next, [{ y: -4 }, { y: -6 }, { y: -5 }, { y: -2 }, { y: 1 }, { y: 1 }], { done: () => on.star(middle(next)) });
      if (from) on.toss('motion-spark motion-trail', 5, 5, middle(from), middle(next), 14, 9, star => { star.remove(); jump(); }); else jump();
    };
    if (stamp) on.waits(stamp, wait, () => on.move(stamp, LANDS, { done: () => { on.star(middle(stamp)); open(stamp); } }));
    else on.move(map, [{}], { delay: wait * STEP, channel: 'pause', done: () => open() });
  });
}
