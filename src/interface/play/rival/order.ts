/** A glint runs from the King's pointing finger to the attacking piece as it winds up. */
export interface Point { x: number; y: number }

export function orderFlight(start: Point, end: Point, lift: number) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const arc = Math.min(distance * .12, lift);
  // Follow a shallow curve. The glint lands on the attacker and is gone before contact.
  return Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const x = start.x + t * dx, y = start.y + t * dy - 4 * arc * t * (1 - t);
    // Keep westward angles continuous as the arc levels out. A jump at ±π spins the tail.
    const slope = dy + 4 * arc * (2 * t - 1);
    const angle = dx < 0 ? Math.PI - Math.atan2(slope, -dx) : Math.atan2(slope, dx);
    return { x, y, angle, length: Math.min(188, .56 * distance) * Math.sin(Math.PI * t) };
  });
}

export function command(table: HTMLElement, root: HTMLElement, stance: HTMLElement, pace: () => number) {
  const pose = document.createElement('span');
  pose.className = 'rival-command';
  root.append(pose);
  const spark = document.createElement('span');
  spark.className = 'rival-order';
  spark.setAttribute('aria-hidden', 'true');
  const tail = document.createElement('span');
  spark.append(tail);
  table.append(spark);

  // The arm reaches sideways on the desk and down over the phone. Only decode the pose in use.
  const art = new Image();
  art.alt = ''; art.draggable = false;
  const arm = art.cloneNode() as HTMLImageElement;
  pose.append(art, arm);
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

  function order(square: number) {
    const rate = pace();
    if (!rate || !art.complete || !art.naturalWidth) return false;
    const cell = table.querySelector<HTMLElement>(`.play-square[data-square="${square}"]`);
    if (!cell) return false;
    clear();
    const box = root.getBoundingClientRect(), field = table.getBoundingClientRect(), piece = cell.getBoundingClientRect();
    const x = piece.left + piece.width / 2 - field.left, y = piece.top + piece.height * .35 - field.top;
    const mirror = !wide && x > box.left + box.width / 2 - field.left;
    pose.toggleAttribute('data-right', mirror);
    const tip = { x: box.left - field.left + box.width * (wide ? -.39 : mirror ? .68 : .32),
      y: box.top - field.top + box.height * (wide ? .44 : .93) };
    const duration = 710 * rate;
    const still = wide ? 'rotate(3deg)' : 'none';
    // Match the two visors at the cut. The moving arm sells the turn without a second crown.
    const meet = wide ? 'translate(-2%, 0)' : 'translate(-8%, 0)';
    actions.push(pose.animate([
      { opacity: 1, transform: meet },
      { transform: 'translate(2%, -2%) scale(.96)', offset: .08 },
      { transform: still, offset: .21 },
      { transform: wide ? 'translate(-1%, 1%) rotate(3deg) scale(1.035)' : 'translateY(4%) scale(1.045)', offset: .60 },
      { transform: still, offset: .88 },
      { opacity: 1, transform: meet },
    ], duration), arm.animate([
      { transform: 'rotate(-18deg) scale(.54)' },
      { transform: wide ? 'rotate(18deg) scale(.87)' : 'rotate(17deg) scale(.83)', offset: .11 },
      { transform: 'scale(1.05)', offset: .21 },
      { transform: 'none', offset: .32 }, { transform: 'none', offset: .78 },
      { transform: 'rotate(-15deg) scale(.55)' },
    ], duration), stance.animate([{ opacity: 0 }, { opacity: 0 }], duration));
    const flight = orderFlight(tip, { x, y }, piece.height);
    const delay = 94 * rate;
    trail.push(spark.animate(flight.map(({ x, y, angle }, i) => ({
      transform: `translate(${x}px, ${y}px) rotate(${angle}rad)`, opacity: i === 0 || i === flight.length - 1 ? 0 : .94,
    })), { duration: 133 * rate, delay }),
    tail.animate(flight.map(({ length }) => ({ transform: `scaleX(${length / 100})` })), { duration: 133 * rate, delay }));
    return true;
  }
  return { order, clear, extinguish, leave() {
    clear(); observer.disconnect(); document.removeEventListener('visibilitychange', fit);
    spark.remove(); pose.remove();
  } };
}
