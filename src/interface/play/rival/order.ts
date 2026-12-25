import { follow, stroke } from './quill';
import type { costume } from './gaze';

type Commander = Extract<ReturnType<typeof costume>, { pose: 'shadow' | 'ivory' }>;

// Measured from the upper left of each 288px painting.
const glints = { reach: [92, 263], 'reach-w': [94, 262], beckon: [86, 266], 'beckon-b': [89, 267] } as const;

/** Screen positions in the table, in CSS pixels. */
export interface Point { x: number; y: number }

/** A long approach starts at once. Give the order while the piece still stands on its square. */
export function cue(from: number, to: number, victim: number) {
  const distance = Math.max(Math.abs((from & 7) - (victim & 7)), Math.abs((from >> 3) - (victim >> 3)));
  return from !== to && distance > 1 ? { start: 20, end: 108 } : { start: 113, end: 233 };
}

/** Pivot, arm length and pointing angle come from the two paintings. Mirror the phone art for the far files. */
export function aim(box: Point & { width: number; height: number }, target: Point, wide: boolean, ivory = false, phone?: Commander['phone']) {
  const mirror = !wide && target.x > box.x + box.width / 2;
  const pivot = ivory ? .30 : .32, height = ivory ? 281 : 277;
  const shoulder = { x: box.x + (wide ? .175 : mirror ? 1 - pivot : pivot) * box.width,
    y: box.y + (wide ? .52 : .37 * height / 288) * box.height };
  const x = target.x - shoulder.x, y = target.y - shoulder.y;
  const [u, v] = glints[phone ?? (ivory ? 'beckon' : 'reach')];
  const dx = u - 288 * pivot, dy = v - .37 * height;
  const tilt = wide ? -Math.atan2(y, -x) - (ivory ? .087 : .064) : Math.atan2(mirror ? x : -x, y) + Math.atan2(dx, dy);
  // Leave room for the fingertip above the brass rule when he points almost straight down.
  const distance = Math.hypot(x, y);
  const reach = Math.min(box.width * .56, distance * .84, (.96 * box.height + box.y - shoulder.y) * distance / Math.max(y, 1));
  const ratio = reach / Math.max(1, distance);
  const tip = { x: shoulder.x + x * ratio, y: shoulder.y + y * ratio };
  const length = wide ? ivory ? .556 : .56 : Math.hypot(dx, dy) / 288;
  return { mirror, shoulder, tip, tilt, scale: reach / (box.width * length) };
}

export function orderFlight(start: Point, end: Point, lift: number, sideways = 0) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const arc = Math.min(distance * .12, lift);
  // The middle of the thread is dim. Only the attacker catches the light.
  return Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const bend = 4 * t * (1 - t);
    const x = start.x + t * dx + sideways * bend, y = start.y + t * dy - arc * bend;
    // Keep westward angles continuous as the arc levels out. A jump at ±π spins the tail.
    const slope = dy + 4 * arc * (2 * t - 1), run = dx - 4 * sideways * (2 * t - 1);
    const angle = dx < 0 && !sideways ? Math.PI - Math.atan2(slope, -run) : Math.atan2(slope, run);
    return { x, y, angle, length: Math.min(1.2, .006 * distance) * Math.sin(Math.PI * t) };
  });
}

/** A single tapered stroke between two fixed points. A moving spark can light the wrong piece. */
function thread(curve: ReturnType<typeof orderFlight>) {
  const edge = (side: number) => curve.map(({ x, y, angle, length }) =>
    (x + side * length * Math.sin(angle)).toFixed(1) + ' ' + (y - side * length * Math.cos(angle)).toFixed(1));
  return 'M' + [...edge(-1), ...edge(1).reverse()].join('L') + 'Z';
}

export function orderLight(table: HTMLElement) {
  const spark = document.createElement('span');
  spark.className = 'rival-order';
  spark.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const stroke = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const glow = stroke.cloneNode() as SVGPathElement;
  const gleam = document.createElement('span');
  line.append(glow, stroke);
  spark.append(line, gleam);
  table.append(spark);
  function show(curve: ReturnType<typeof orderFlight>, timing: KeyframeAnimationOptions) {
    const { x, y } = curve.at(-1)!;
    const ray = thread(curve);
    glow.setAttribute('d', ray); stroke.setAttribute('d', ray);
    gleam.style.left = x + 'px'; gleam.style.top = y + 'px';
    return [spark.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .64 }, { opacity: 0 }], timing),
      gleam.animate([{ transform: 'scale(.5)' }, { transform: 'scale(1.15)', offset: .48 }, { transform: 'scale(.72)' }], timing)];
  }
  return { show, remove: () => spark.remove() };
}

export function command(table: HTMLElement, root: HTMLElement, stance: HTMLElement, eyes: HTMLElement, pace: () => number, suit: Commander) {
  const ivory = suit.pose === 'ivory';
  const pose = document.createElement('span');
  pose.className = 'rival-command';
  root.append(pose);
  const spark = orderLight(table);
  const quill = new Image();
  quill.alt = ''; quill.className = 'rival-quill'; quill.draggable = false;
  const layer = document.createElement('span');
  layer.className = 'rival-pin';
  let unpin: (() => void) | undefined;
  // The arm reaches sideways on the desk and down over the phone. Only decode the pose in use.
  const art = new Image();
  art.alt = ''; art.draggable = false;
  const arm = art.cloneNode() as HTMLImageElement;
  const visor = eyes.cloneNode(true) as HTMLElement;
  const labels = table.querySelectorAll<HTMLElement>('.play-opponent-group > :is(strong,.play-power)');
  pose.append(art, arm, visor);
  const actions: Animation[] = [];
  const trail: Animation[] = [];
  function extinguish() {
    unpin?.(); unpin = undefined;
    for (const action of trail.splice(0)) action.cancel();
  }
  function clear() {
    extinguish();
    for (const action of actions.splice(0)) action.cancel();
  }
  let wide = false;
  function ready() {
    const next = table.dataset.form === 'wide';
    if (next === wide && art.src) return;
    clear();
    if (ivory && !quill.src && table.querySelector('.play-rival-cards')) {
      quill.src = '/ui/rival/quill.webp';
      layer.append(quill);
      table.append(layer);
      void quill.decode().catch(() => {});
    }
    wide = next;
    const file = wide ? suit.desk : suit.phone;
    arm.src = art.src = '/ui/rival/' + file + '.webp';
    void art.decode().catch(() => {});
  }

  function prepare(square: number, other?: number) {
    const rate = pace();
    if (!rate || !art.complete || !art.naturalWidth) return;
    const cell = table.querySelector<HTMLElement>(`.play-square[data-square="${square}"]`);
    if (!cell) return;
    clear();
    // Read both ranks before turning the shoulder or starting the arm animations.
    const box = root.getBoundingClientRect(), field = table.getBoundingClientRect(), piece = cell.getBoundingClientRect();
    const mark = other == null ? undefined : other === square ? piece
      : table.querySelector<HTMLElement>(`.play-square[data-square="${other}"]`)?.getBoundingClientRect();
    const x = piece.left + piece.width / 2 - field.left, y = piece.top + piece.height * .35 - field.top;
    const bounds = { x: box.left - field.left, y: box.top - field.top, width: box.width, height: box.height };
    const reach = aim(bounds, { x, y }, wide, ivory, suit.phone);
    pose.toggleAttribute('data-right', reach.mirror);
    return { rate, field, bounds, piece, mark, x, y, ...reach };
  }

  function point(square: number, from?: number) {
    const reach = prepare(square, quill.naturalWidth ? from : undefined);
    if (!reach) return;
    const { rate, tilt, scale } = reach;
    const beat = { duration: 292 * rate, fill: 'forwards' as const, easing: 'ease-out' };
    const aimAt = `rotate(${tilt}rad) scale(${scale})`;
    actions.push(stance.animate([{ opacity: 0 }, { opacity: 0 }], beat),
      pose.animate([{ opacity: 1, transform: 'translate(3%, -2%) scale(.96)' },
        { transform: 'translateY(2%) scale(1.035)', offset: .58 }, { opacity: 1, transform: 'none' }], beat),
      arm.animate([{ transform: 'rotate(9deg) scale(.78)' }, { transform: aimAt, offset: .65 }, { transform: aimAt }], beat),
      visor.animate([{ transform: 'scaleY(.32)' }, { transform: 'scaleY(1.2)', offset: .45 }, { transform: 'scaleY(.72)' }], beat));
    if (reach.mark) {
      const { tip, x, y, piece, mark: cell, field, bounds } = reach;
      const actor = { x: cell.left + cell.width / 2 - field.left, y: cell.top + cell.height * .25 - field.top };
      const end = { x, y: y - piece.height * .1 };
      const path = stroke(tip, end, actor, piece.width, wide, bounds.x + bounds.width / 2);
      if (path) {
        quill.style.width = path.width + 'px';
        quill.style.height = path.height + 'px';
        // Card playback already runs the strike at fast speed in both motion settings.
        const flight = quill.animate(path.keys, { delay: 112 * rate, duration: path.duration });
        trail.push(flight);
        unpin = follow(table, layer, flight, square, field, tip, end, wide);
      }
    }
    return clear;
  }

  function order(square: number, victim: number, to: number) {
    const reach = prepare(square, victim);
    if (!reach) return false;
    const { rate, field, bounds, piece, mark, x, y, mirror, tip, tilt, scale } = reach;
    const follow = mark && aim(bounds, { x: mark.left + mark.width / 2 - field.left, y: mark.top + mark.height * .35 - field.top }, wide, ivory, suit.phone);
    // Follow the blow with the same arm. Never swap hands midway across the board.
    const finish = follow && follow.mirror === mirror ? follow : { tilt, scale };
    const duration = 710 * rate;
    const { start, end } = cue(square, to, victim), rush = start < 100;
    const raised = start / 710, sweep = end / 710;
    const aimAt = `rotate(${tilt}rad) scale(${scale})`;
    const meet = wide ? 'translate(-2%, 0)' : 'translate(-8%, 0)';
    // Set the pointing pose before the light joins the two ends. Neither end moves during the stroke.
    actions.push(pose.animate([
      { opacity: 1, transform: meet },
      { transform: rush ? meet : 'translate(2%, -2%) scale(.96)', offset: raised * .41 },
      { transform: 'none', offset: raised }, { transform: 'none', offset: sweep },
      { transform: 'translateY(2%) scale(1.035)', offset: .61 },
      { transform: 'none', offset: .86 },
      { opacity: 1, transform: meet },
    ], duration), arm.animate([
      { transform: rush ? aimAt : 'rotate(-18deg) scale(.54)' },
      { transform: rush ? aimAt : 'rotate(16deg) scale(.85)', offset: raised * .41 },
      { transform: aimAt, offset: raised }, { transform: aimAt, offset: sweep },
      { transform: `rotate(${finish.tilt}rad) scale(${finish.scale})`, offset: .58 },
      { transform: `rotate(${finish.tilt}rad) scale(${finish.scale})`, offset: .78 },
      { transform: 'rotate(-15deg) scale(.55)' },
    ], duration), stance.animate([{ opacity: 0 }, { opacity: 0 }], duration),
    visor.animate([{ transform: 'scaleY(.32)' }, { transform: 'scale(1.12,1.45)', offset: .135 },
      { transform: 'none', offset: .3 }, { transform: 'scaleY(.45)', offset: .76 }, { transform: 'none' }], duration));
    if (wide) for (const label of labels) actions.push(label.animate([{ opacity: 1 }, { opacity: 0, offset: .1 },
      { opacity: 0, offset: .87 }, { opacity: 1 }], duration));
    // Let a vertical order curve around the helmets in its file.
    const arc = Math.min(piece.width * .5, Math.hypot(x - tip.x, y - tip.y) * .146);
    const curve = orderFlight(tip, { x, y }, wide ? arc : 0, wide ? 0 : mirror ? -arc : arc);
    const timing = { duration: (end - start) * rate, delay: start * rate };
    trail.push(...spark.show(curve, timing));
    return true;
  }
  return { point, order, ready, clear, extinguish, leave() {
    clear(); spark.remove(); pose.remove(); layer.remove();
  } };
}
