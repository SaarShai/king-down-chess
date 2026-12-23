/** Screen positions in the table, in CSS pixels. */
export interface Point { x: number; y: number }

/** Pivot, arm length and pointing angle come from the two paintings. Mirror the phone art for the far files. */
export function aim(box: Point & { width: number; height: number }, target: Point, wide: boolean) {
  const mirror = !wide && target.x > box.x + box.width / 2;
  const shoulder = { x: box.x + (wide ? .175 : mirror ? .68 : .32) * box.width,
    y: box.y + (wide ? .52 : .37 * 277 / 288) * box.height };
  const x = target.x - shoulder.x, y = target.y - shoulder.y;
  const tilt = wide ? -Math.atan2(y, -x) - .064 : Math.atan2(mirror ? x : -x, y);
  // Leave room for the fingertip above the brass rule when he points almost straight down.
  const distance = Math.hypot(x, y);
  const reach = Math.min(box.width * .56, distance * .84, (.96 * box.height + box.y - shoulder.y) * distance / Math.max(y, 1));
  const ratio = reach / Math.max(1, distance);
  const tip = { x: shoulder.x + x * ratio, y: shoulder.y + y * ratio };
  return { mirror, shoulder, tip, tilt, scale: reach / (box.width * .56) };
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
function thread(tip: Point, end: Point, cell: number, wide: boolean, mirror: boolean) {
  // Let a vertical order curve around the helmets in its file.
  const arc = Math.min(cell * .5, Math.hypot(end.x - tip.x, end.y - tip.y) * .146);
  const curve = orderFlight(tip, end, wide ? arc : 0, wide ? 0 : mirror ? -arc : arc);
  const edge = (side: number) => curve.map(({ x, y, angle, length }) =>
    (x + side * length * Math.sin(angle)).toFixed(1) + ' ' + (y - side * length * Math.cos(angle)).toFixed(1));
  return 'M' + [...edge(-1), ...edge(1).reverse()].join('L') + 'Z';
}

export function command(table: HTMLElement, root: HTMLElement, stance: HTMLElement, eyes: HTMLElement, pace: () => number) {
  const pose = document.createElement('span');
  pose.className = 'rival-command';
  root.append(pose);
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

  // The arm reaches sideways on the desk and down over the phone. Only decode the pose in use.
  const art = new Image();
  art.alt = ''; art.draggable = false;
  const arm = art.cloneNode() as HTMLImageElement;
  const visor = eyes.cloneNode(true) as HTMLElement;
  const label = table.querySelector<HTMLElement>('.play-opponent-group > strong');
  pose.append(art, arm, visor);
  const actions: Animation[] = [];
  const trail: Animation[] = [];
  function extinguish() {
    for (const action of trail.splice(0)) action.cancel();
  }
  function clear() {
    extinguish();
    for (const action of actions.splice(0)) action.cancel();
  }
  let wide = false;
  const fit = () => {
    const next = table.dataset.form === 'wide';
    if (!pace()) { clear(); return; }
    if (next === wide && art.src) return;
    clear();
    wide = next;
    arm.src = art.src = wide ? '/ui/rival/point.webp' : '/ui/rival/reach.webp';
    void art.decode().catch(() => {});
  };
  const observer = new MutationObserver(fit);
  observer.observe(table, { attributeFilter: ['data-form', 'data-symbols'] });
  observer.observe(document.documentElement, { attributeFilter: ['data-board-style', 'data-motion'] });
  document.addEventListener('visibilitychange', fit);
  fit();

  function order(square: number, victim = square) {
    const rate = pace();
    if (!rate || !art.complete || !art.naturalWidth) return false;
    const cell = table.querySelector<HTMLElement>(`.play-square[data-square="${square}"]`);
    if (!cell) return false;
    clear();
    const box = root.getBoundingClientRect(), field = table.getBoundingClientRect(), piece = cell.getBoundingClientRect();
    const x = piece.left + piece.width / 2 - field.left, y = piece.top + piece.height * .35 - field.top;
    const bounds = { x: box.left - field.left, y: box.top - field.top, width: box.width, height: box.height };
    const { mirror, tip, tilt, scale } = aim(bounds, { x, y }, wide);
    const mark = table.querySelector<HTMLElement>(`.play-square[data-square="${victim}"]`)?.getBoundingClientRect();
    const follow = mark && aim(bounds, { x: mark.left + mark.width / 2 - field.left, y: mark.top + mark.height * .35 - field.top }, wide);
    // Follow the blow with the same arm. Never swap hands midway across the board.
    const finish = follow && follow.mirror === mirror ? follow : { tilt, scale };
    pose.toggleAttribute('data-right', mirror);
    const duration = 710 * rate;
    const aimAt = `rotate(${tilt}rad) scale(${scale})`;
    const meet = wide ? 'translate(-2%, 0)' : 'translate(-8%, 0)';
    // Set the pointing pose before the light joins the two ends. Neither end moves during the stroke.
    actions.push(pose.animate([
      { opacity: 1, transform: meet },
      { transform: 'translate(2%, -2%) scale(.96)', offset: .066 },
      { transform: 'none', offset: .16 }, { transform: 'none', offset: .33 },
      { transform: 'translateY(2%) scale(1.035)', offset: .61 },
      { transform: 'none', offset: .86 },
      { opacity: 1, transform: meet },
    ], duration), arm.animate([
      { transform: 'rotate(-18deg) scale(.54)' },
      { transform: 'rotate(16deg) scale(.85)', offset: .066 },
      { transform: aimAt, offset: .16 }, { transform: aimAt, offset: .33 },
      { transform: `rotate(${finish.tilt}rad) scale(${finish.scale})`, offset: .58 },
      { transform: `rotate(${finish.tilt}rad) scale(${finish.scale})`, offset: .78 },
      { transform: 'rotate(-15deg) scale(.55)' },
    ], duration), stance.animate([{ opacity: 0 }, { opacity: 0 }], duration),
    visor.animate([{ transform: 'scaleY(.32)' }, { transform: 'scale(1.12,1.45)', offset: .135 },
      { transform: 'none', offset: .3 }, { transform: 'scaleY(.45)', offset: .76 }, { transform: 'none' }], duration));
    if (wide && label) actions.push(label.animate([{ opacity: 1 }, { opacity: 0, offset: .1 },
      { opacity: 0, offset: .87 }, { opacity: 1 }], duration));
    const ray = thread(tip, { x, y }, piece.width, wide, mirror);
    glow.setAttribute('d', ray); stroke.setAttribute('d', ray);
    gleam.style.left = x + 'px'; gleam.style.top = y + 'px';
    const timing = { duration: 120 * rate, delay: 113 * rate };
    trail.push(spark.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .64 }, { opacity: 0 }], timing),
      gleam.animate([{ transform: 'scale(.5)' }, { transform: 'scale(1.15)', offset: .48 }, { transform: 'scale(.72)' }], timing));
    return true;
  }
  return { order, clear, extinguish, leave() {
    clear(); observer.disconnect(); document.removeEventListener('visibilitychange', fit);
    spark.remove(); pose.remove();
  } };
}
