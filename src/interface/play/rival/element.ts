import type { DramaMove } from '../drama';
import { hasDecree } from '../cast';
import { cue, orderFlight, orderLight, type Point } from './order';

interface Paintings { release: string; guard: string; charge: 'shard' | 'fire' | 'wings' | null }

/** Captures already have an impact reaction. A power without a capture gets a raised guard. */
export function defend(move: DramaMove) {
  if (!move.yours || !move.cast || move.captured.length) return 0;
  return move.cast.name === 'Strike' || move.cast.name === 'Haste' ? 1250 : 850;
}

/** Always-on powers have no charge. A card already has a gesture of its own. */
export function signal(move: DramaMove, earth: boolean) {
  if (move.yours || move.cast?.kind === 'card') return null;
  if (move.cast) return 'cast';
  if (move.captured.length) return 'attack';
  return earth && move.piece && move.from !== move.to ? 'advance' : null;
}

/** The next action or handover lowers a casting arm. Other gestures end on their own. */
export function release(kind: NonNullable<ReturnType<typeof signal>>, rate: number) {
  if (kind === 'cast') return { duration: 900 * rate, fill: 'forwards' } as const;
  return { duration: (kind === 'attack' ? 690 : 365) * rate, fill: 'none' } as const;
}

/** A king who stands up on the board receives his own cue before he sends the piece. */
export function source(move: DramaMove) {
  return move.cast?.kind === 'power' && hasDecree(move.cast.name)
    ? `.play-square[aria-label$=" ${move.by ? 'Black' : 'White'} King"]`
    : `.play-square[data-square="${move.from}"]`;
}

/** A cast passes above the name. An order from the lowered hand follows the brass rule below it. */
export function arc(start: Point, end: Point, rail?: Point, below = false) {
  if (!rail || rail.x <= end.x || rail.x >= start.x) {
    return orderFlight(start, end, 0, (end.x < start.x ? 1 : -1) * 18);
  }
  const rise = below ? rail.y + 18 : Math.max(32, Math.min(end.y, rail.y - 62));
  const run = start.x - end.x;
  return Array.from({ length: 19 }, (_, i) => {
    const t = i / 18, x = start.x - run * t;
    const point = x > rail.x ? start : end;
    const u = (x - rail.x) / (point.x - rail.x);
    const y = rise + (point.y - rise) * u * u;
    const slope = 2 * u * (point.y - rise) / (point.x - rail.x);
    return { x, y, angle: Math.PI + Math.atan(slope), length: Math.sin(Math.PI * t) };
  });
}

export function castFlight(start: Point, end: Point, rail?: Point) {
  const curve = arc(start, end, rail);
  const tail = Math.min(1, Math.hypot(end.x - start.x, end.y - start.y) / 560);
  const trail = curve.map(({ angle, length }) => ({ transform: `rotate(${angle}rad) scaleX(${length * tail})` }));
  const travel = curve.map(({ x, y }, i) => {
    const t = i / (curve.length - 1);
    return { transform: `translate(${x}px,${y}px) scale(${1 - t * .51})`, opacity: Math.min(1, (1 - t) * 6) };
  });
  return { travel, trail };
}

export function caster(table: HTMLElement, root: HTMLElement, armour: HTMLElement, art: Paintings, pace: () => number) {
  const power = table.querySelector<HTMLElement>('.play-opp .play-power');
  const body = new Image();
  body.alt = ''; body.className = 'rival-release'; body.draggable = false;
  armour.after(body);
  const guard = new Image();
  guard.alt = ''; guard.className = 'rival-guard'; guard.draggable = false;
  const crossed = [...armour.children];
  armour.append(guard);
  // His raised gauntlet crosses in front of the independently turning visor.
  const claw = art.charge === null ? guard.cloneNode() as HTMLImageElement : null;
  if (claw) { claw.classList.add('rival-claw'); armour.append(claw); }
  const charge = document.createElement('span');
  charge.className = 'rival-charge';
  if (art.charge && power && power.dataset.spent !== 'true') {
    const image = new Image();
    image.alt = ''; image.draggable = false;
    image.src = art.charge === 'wings' ? '/ui/emblems/stratus.webp' : '/ui/rival/' + art.charge + '.webp';
    charge.append(image);
    armour.append(charge);
  }
  const light = charge.cloneNode(true) as HTMLElement;
  light.className = 'rival-flight';
  light.setAttribute('aria-hidden', 'true');
  const tail = document.createElement('i');
  light.prepend(tail);
  table.append(light);
  const spark = orderLight(table);
  const actions: Animation[] = [], flight: Animation[] = [];
  function extinguish() {
    for (const anim of flight.splice(0)) anim.cancel();
  }
  function clear() {
    extinguish();
    for (const anim of actions.splice(0)) anim.cancel();
  }
  function ready() {
    if (!body.src) {
      body.src = '/ui/rival/' + art.release + '.webp';
      void body.decode().catch(() => {});
    }
    if (!guard.src && table.querySelector('.play-own [data-uses=true][data-spent=false]')) {
      guard.src = '/ui/rival/' + art.guard + '.webp';
      if (claw) claw.src = guard.src;
      void guard.decode().catch(() => {});
    }
  }

  function brace(move: DramaMove) {
    const beat = defend(move), rate = pace();
    if (!rate || !beat || !guard.naturalWidth) return 0;
    const timing = { duration: beat * rate, delay: 100 * rate, easing: 'ease-out' };
    const lift = art.charge ? 'translateY(7%) rotate(10deg)' : 'translateY(6%) rotate(8deg)';
    for (const layer of crossed) actions.push(layer.animate([{ opacity: 0 }, { opacity: 0 }], timing));
    const raise = [{ opacity: 1, transform: lift }, { transform: 'rotate(-3deg)', offset: .17 },
      { transform: 'none', offset: .33 }, { transform: 'none', offset: .8 }, { opacity: 1, transform: lift }];
    actions.push(guard.animate(raise, timing));
    if (claw) actions.push(claw.animate(raise, timing));
    if (art.charge === 'fire') actions.push(charge.animate([
      { transform: 'none' }, { transform: 'translateX(-39%)', offset: .17 },
      { transform: 'translateX(-39%)', offset: .8 }, { transform: 'none' },
    ], timing));
    return beat;
  }

  // Earth lowers the claw over the board after the card leaves his palm.
  function point() {
    const rate = pace();
    if (!rate || !body.naturalWidth || art.charge !== null) return;
    const beat = { duration: 260 * rate, fill: 'forwards' as const, easing: 'ease-out' };
    actions.push(armour.animate([{ opacity: 0 }, { opacity: 0 }], beat),
      body.animate([{ opacity: 1, transform: 'translate(7%,-6%) rotate(10deg) scale(.84)' },
        { transform: 'translateY(1%) scale(1.025)', offset: .57 }, { opacity: 1, transform: 'none' }], beat));
    return clear;
  }

  const earth = art.charge === null, fire = art.charge === 'fire', sky = art.charge === 'wings';
  function order(move: DramaMove) {
    const rate = pace(), kind = signal(move, earth);
    if (!rate || !kind || !body.naturalWidth) return false;
    const beat = release(kind, rate);
    const cueTime = kind === 'attack' ? cue(move.from, move.to, move.captured[0].square)
      : earth && kind === 'cast' ? { start: 30, end: 136 } : null;
    const begin = sky ? 'translateY(7%) scale(.66,1)' : fire ? 'translateY(5%) scale(.77,.94)' :
      earth ? 'translate(7%,-6%) rotate(10deg) scale(.84)' : 'translate(5%,-7%) scale(.88)';
    const full = fire || sky ? 'translateY(-2%) scaleX(1.04)' : earth ? 'translateY(1%) scale(1.025)' : 'translateY(2%) scale(1.02)';
    const raised = cueTime ? cueTime.start * rate / beat.duration : .18;
    // Measure the outstretched hand before the first keyframe folds it in.
    if (kind !== 'advance') launch(move, rate, cueTime);
    // Cut only the arms. The crown, gaze and collar stay in place while the hands open.
    actions.push(armour.animate([{ opacity: 0 }, { opacity: 0 }], beat),
      body.animate([{ opacity: 1, transform: begin }, { transform: full, offset: raised },
        { transform: 'none', offset: .39 }, { transform: 'none', offset: .82 },
        { transform: kind === 'cast' ? 'none' : begin, opacity: 1 }], beat));
    return true;
  }

  function launch(move: DramaMove, rate: number, cueTime: ReturnType<typeof cue> | null) {
    const piece = table.querySelector<HTMLElement>(source(move))?.getBoundingClientRect();
    if (!piece) return;
    const box = root.getBoundingClientRect(), field = table.getBoundingClientRect();
    const row = root.parentElement!.getBoundingClientRect();
    const aim = { x: piece.left - field.left + piece.width / 2, y: piece.top - field.top + piece.height * .35 };
    const below = cueTime && !sky;
    const rail = table.dataset.form === 'wide' ? { x: row.left - field.left, y: (below ? row.bottom : row.top) - field.top } : undefined;
    if (cueTime) {
      const arms = sky ? body.getBoundingClientRect() : null;
      const from = arms
        ? { x: arms.left - field.left + arms.width * .06, y: arms.top - field.top + arms.height * .2 }
        : fire
        ? { x: box.left - field.left + box.width * .09, y: box.top - field.top + box.height * .69 }
        : { x: box.left - field.left + box.width * (earth ? -.05 : .06), y: box.top - field.top + box.height * .94 };
      const { start, end } = cueTime;
      flight.push(...spark.show(arc(from, aim, rail, !sky), { duration: (end - start) * rate, delay: start * rate }));
      return;
    }
    const gem = charge.getBoundingClientRect();
    if (!gem.width) return;
    const from = { x: gem.left - field.left + gem.width / 2, y: gem.top - field.top + gem.height / 2 };
    const { travel, trail } = castFlight(from, aim, rail);
    light.style.width = gem.width + 'px'; light.style.height = gem.height + 'px';
    const timing = { duration: (fire ? 197 : sky ? 159 : 143) * rate };
    flight.push(light.animate(travel, timing), tail.animate(trail, timing));
  }
  return { point, order, brace, ready, clear, extinguish, leave() {
    clear(); spark.remove(); light.remove(); body.remove();
  } };
}
