import { burst, ease, onFrame, pulse, reducedMotion, sound, Spring, tween, type Effect } from "./fx";
import { shortCardSound } from "../../render/lands/card-way";
import { bindControls } from "./fx/controls";
import { door } from "../motion/door";
import { rise, sink } from "../motion/screens";
import { hold } from "../motion/meet";
import { pixel, poses, second, settle, unit, whole } from "../motion/play";

// Interface motion: the owner's choices (runs/motion/decisions.md) with the values of runs/motion/motion-spec.md.
// Durations and the plain curves are tokens in ui/tokens.css. The spring, heavy and back curves come from the
// formulas of labs/motion2/lab.js:64-71 and go on :root as CSS linear() tokens, so CSS and JS share them.
// Rules (spec section 0): the state changes at once, motion follows, no motion blocks a tap.

export const E = {
  out3: (t: number) => 1 - (1 - t) ** 3,
  io3: (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
  spring(z: number) { const w = 4.6 / z, wd = w * Math.sqrt(1 - z * z); return (t: number) => t >= 1 ? 1 : 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t)); },
  backIn: (c: number) => (t: number) => (c + 1) * t * t * t - c * t * t,
  /** Weight: slow start, firm arrival, one small settle past the end and back. */
  heavy: (a: number) => (t: number) => t < .72 ? (1 + a) * E.io3(t / .72) : 1 + a * (1 - E.out3((t - .72) / .28)),
};
export const springZ = (s: number) => Math.max(.3, Math.min(.8, .78 - .19 * s));
/** A CSS linear() easing from samples of `f`. */
export const linear = (f: (t: number) => number, n = 48) => `linear(${Array.from({ length: n + 1 }, (_, i) => +f(i / n).toFixed(4)).join(', ')})`;

const root = document.documentElement;
export const token = (name: string) => getComputedStyle(root).getPropertyValue(name).trim();
/** A time token in ms (the CSS build may write it in s). */
export const ms = (name: string) => { const value = token(name); return parseFloat(value) * (/\ds$/.test(value) ? 1000 : 1); };
const S = () => parseFloat(token('--motion-strength')) || 2;
/** The curves that CSS cannot write as a cubic-bezier, at the current strength. */
export function curves(s: number): Record<string, string> {
  return {
    '--ease-spring': linear(E.spring(springZ(s))), '--ease-label': linear(E.heavy(.035 * s)),
    // The game screen carries the board, and the board never goes past its place: Weight with no settle (b5 repair).
    '--ease-screen-in': linear(E.heavy(0)), '--ease-vanish': linear(E.backIn(1.6)),
  };
}
// Read with the other root tokens, before the first layout. A spent power disarms
// after the controls change, just as the board needs to draw the first cast frame.
const disarmStyle = { strength: S(), ms: ms('--dur-disarm'), easing: token('--ease-out3') };
for (const [name, value] of Object.entries(curves(disarmStyle.strength))) root.style.setProperty(name, value);

/** Reduced motion: the system setting or the game's motion setting Off (main.ts sets the attribute). */
export const calm = () => root.dataset.motion === 'reduce';

// Presses, sliding choices and switches: fx/controls.ts and fx/slides.ts.
bindControls(sound, pulse);

/** A power goes back to rest when it is disarmed: a short bright bump (section 4). The halo is CSS, so it stops at once. */
export function disarm(el: HTMLElement) {
  if (calm() || pixel() && !second()) return;
  const { strength: s, easing } = disarmStyle;
  el.animate([{ filter: 'brightness(1.08)' }, { filter: `brightness(${1.08 + .7 * s}) blur(${1.2 * s}px)`, offset: .5 }, { filter: 'brightness(1) blur(0px)' }], { duration: time(disarmStyle.ms), easing });
}

/** A text swap: Exact for messages (section 9), Weight when the turn is sent (section 3). */
export function swapText(node: HTMLElement, text: string, _kind: 'exact' | 'weight' = 'exact') {
  const old = node.textContent ?? '';
  if (old === text) return;
  node.textContent = text;
  // One readable label (joy item 1, Single-label Exact): no outgoing copy and no travel; the new label fades from 0.7 over 120 ms.
  if (!old || calm()) return;
  node.animate([{ opacity: .7 }, { opacity: 1 }], { duration: time(120), easing: 'linear' });
}

/** An error line arrives and shakes (section 9). */
export function shake(node: HTMLElement) {
  if (calm()) { node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms('--dur-reduced-in') }); return; }
  const s = S(), d = ms('--dur-shake');
  node.animate([{ transform: `translateY(${8 * s}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: ms('--dur-msg-in'), easing: token('--ease-out5') });
  node.animate(Array.from({ length: 13 }, (_, i) => ({ transform: `translateX(${4 * s * Math.sin(2 * Math.PI * 2 * i / 12) * (1 - i / 12)}px)` })), { duration: d, composite: 'add' });
}

/** Carry only the saved position. The real board and its input grid stay at their final size. */
function carryPosition(from: HTMLElement, to: HTMLElement, back: boolean, source?: HTMLElement) {
  const card = back ? to.querySelector<HTMLElement>('.home-resume-wide[data-saved]') : source;
  if (!card?.matches('.home-resume-wide[data-saved]')) return;
  const preview = card.querySelector<HTMLElement>('.mini-board');
  const game = back ? from : to;
  if (!preview || game.hasAttribute('data-puzzle') || game.hasAttribute('data-online') || game.querySelector('.play-result')) return;
  const board = game.querySelector<HTMLElement>('.play-board');
  if (!board || !board.offsetWidth || !preview.offsetWidth) return;
  // The tilted board is already drawn. Reveal that single projection with the screen fade.
  if (board.querySelector('.kd-paper-board')) return;
  const a = preview.getBoundingClientRect(), b = board.getBoundingClientRect();
  const copy = document.createElement('div');
  copy.className = 'home-card home-resume-wide home-growing-card';
  copy.inert = true; copy.setAttribute('aria-hidden', 'true');
  const image = preview.cloneNode(true) as HTMLElement;
  const size = preview.offsetWidth;
  Object.assign(image.style, { width: size + 'px', height: size + 'px' });
  copy.append(image);
  Object.assign(copy.style, { left: '0px', top: '0px', width: size + 'px', height: size + 'px', margin: '0' });
  const at = (box: DOMRect, ratio: number) =>
    `translate3d(${box.x + (box.width - size) / 2}px, ${box.y + (box.height - size) / 2}px, 0) scale(${ratio})`;
  const mini = at(a, 1), full = at(b, b.width / a.width);
  document.body.append(copy);
  const duration = time(238);
  const move = copy.animate([{ transform: back ? full : mini }, { transform: back ? mini : full }],
    { duration, easing: 'cubic-bezier(.22,.76,.24,1)', fill: 'both' });
  // Keep one board visible while the surrounding controls change. Never scale the live grid.
  const frames = [
    move,
    copy.animate([{ opacity: 1 }, { opacity: 1, offset: back ? .8 : .54 }, { opacity: 0 }], { duration, fill: 'both' }),
    (back ? preview : board).animate([{ opacity: 0 }, { opacity: 0, offset: back ? .78 : .56 }, { opacity: 1 }], { duration }),
    to.animate([{ opacity: 0 }, { opacity: 0, offset: back ? .18 : 0 }, { opacity: 1 }], { duration }),
  ];
  if (back) {
    frames.push(
      board.animate([{ opacity: 0 }, { opacity: 0 }], { duration, fill: 'forwards' }),
      from.animate([{ opacity: 1 }, { opacity: 0, offset: .18 }, { opacity: 0 }], { duration, fill: 'forwards' }),
    );
  }
  const finish = () => { for (const animation of frames) animation.finish(); };
  window.addEventListener('pointerdown', finish, { once: true, capture: true });
  return move.finished.catch(() => {}).finally(() => {
    copy.remove();
    window.removeEventListener('pointerdown', finish, true);
  });
}

/** Screen change home to game, and back. The game fades at its final position so its squares take input at once. */
export async function screenChange(from: HTMLElement, to: HTMLElement, back = false, source?: HTMLElement): Promise<void> {
  window.scrollTo(0, 0);
  // A window in Home, from the button that was pressed: the match stands behind it already (motion/door.ts).
  if (!calm() && root.dataset.moves !== 'off' && (back ? to : from).matches('.play-home')) {
    const home = back ? to : from;
    if (!back) { home.inert = true; home.setAttribute('aria-hidden', 'true'); }
    await door(home, back ? home.querySelector('.home-resume-cta, .play-gold') : source, !back);
    if (!back) home.hidden = true;
    return;
  }
  const travel = !calm() && carryPosition(from, to, back, source);
  // The game's fade starts over the opaque page ground, after the Home artwork has left.
  if (!back) from.hidden = true;
  if (travel) { await travel; return; }
  if (calm()) return; // reduced motion: the other screen, at once
  if (!back) {
    await to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: time(120), easing: 'linear' }).finished;
  } else {
    const s = S(), down = `translateY(${8 * s}px) scale(${1 - .05 * s})`;
    to.animate([{ transform: down, filter: 'brightness(.5)' }, { transform: 'none', filter: 'brightness(1)' }], { duration: ms('--dur-screen-back'), easing: token('--ease-io3') });
    await from.animate([{ transform: 'none' }, { transform: `translateY(${innerHeight}px)` }], { duration: ms('--dur-screen-out'), easing: token('--ease-in3'), fill: 'forwards' }).finished;
  }
}

/** Pixel: the card leaves the hand and is small on its way to its square. */
function cardHop(card: HTMLElement, host: HTMLElement, x: number, y: number): () => void {
  const face = card.querySelector('img'), u = unit(), bounds = host.getBoundingClientRect(), box = card.getBoundingClientRect();
  if (!face) return () => {};
  const small = document.createElement('div'), w = 17 * u, h = 24 * u;
  small.className = 'motion-card'; small.setAttribute('aria-hidden', 'true'); small.append(face.cloneNode());
  Object.assign(small.style, { left: `${whole(x - bounds.left - w / 2)}px`, top: `${whole(y - bounds.top - h * .8)}px`, width: `${w}px`, height: `${h}px` });
  host.append(small);
  const dx = (box.left + box.width / 2 - x) / u, dy = (box.top + box.height / 2 - y) / u;
  const at = (k: number, up: number) => ({ x: Math.round(dx * (1 - k)), y: Math.round(dy * (1 - k)) - up });
  // The board lights the square itself: the card only shows where that comes from.
  let peel: (() => void) | undefined;
  const flight = poses(small, [at(.35, 4), at(.8, 8), at(1, 0)], { done: arrived => { if (arrived) peel?.(); small.remove(); } });
  if (flight) peel = shortCardSound(); else small.remove();
  return () => { settle(small); small.remove(); };
}

/** A played card goes to its target on the effect clock. */
export function cardFly(card: HTMLElement, host: HTMLElement, x: number, y: number, _square: number, frost = false): () => void {
  if (reducedMotion()) return () => {};
  if (pixel()) return cardHop(card, host, x, y);
  const box = card.getBoundingClientRect(), wrap = card.cloneNode(true) as HTMLElement;
  const bounds = host.getBoundingClientRect();
  wrap.classList.add('kd-card-fly'); wrap.setAttribute('aria-hidden', 'true'); wrap.inert = true;
  Object.assign(wrap.style, { left: `${box.left - bounds.left}px`, top: `${box.top - bounds.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  host.append(wrap);
  const dx = x - box.left - box.width / 2, dy = y - box.top - box.height / 2;
  const flight = tween(320, t => {
    wrap.style.transform = `translate(${dx * t}px, ${dy * t}px) rotate(${-5 * Math.sin(Math.PI * t)}deg) scale(${1 - .6 * t})`;
    wrap.style.opacity = String(Math.min(1, (1 - t) * 2.2));
  }, { curve: ease.EASE, done: () => { wrap.remove(); if (frost) burst('dust', { x, y }, { count: 6, ms: 380, rise: -8 }); } });
  return () => { flight.cancel(); wrap.remove(); };
}

type Aim = (event?: PointerEvent) => void;
const aims = new WeakMap<Element, Aim>();
/** A finger that sweeps over the hand lifts each card in turn. Touch keeps its events on the first card, so that card asks which one lies under the finger. */
let swept: Element | undefined;
function sweep(card: HTMLElement, event: PointerEvent) {
  const over = [...card.parentElement!.children].find(other => { if (other.matches(':disabled')) return false; const box = other.getBoundingClientRect(); return event.clientX >= box.left && event.clientX < box.right; }) ?? swept; // a gap keeps the last card
  if (over !== swept) {
    if (swept) { aims.get(swept)?.(); if (over && !calm()) { sound('pass', { volume: .26, pitch: 1.2 + Math.random() * .1 }); pulse('tick'); } }
    swept = over;
  }
  if (over) aims.get(over)?.(event);
}
const dropped = () => { if (swept) aims.get(swept)?.(); swept = undefined; };

export function trackCard(card: HTMLButtonElement, frost: boolean) {
  const lift = new Spring(0, 420, 26), tiltX = new Spring(0, 300, 22), tiltY = new Spring(0, 300, 22);
  let frame: Effect | undefined;
  const draw = () => {
    if (pixel()) { card.style.setProperty('--pointer-lift', `${lift.to ? 2 * unit() : 0}px`); return; } // up or down: no tilt, no shine
    card.style.setProperty('--pointer-lift', `${lift.x}px`);
    card.style.setProperty('--tilt-x', `${tiltX.x}deg`);
    card.style.setProperty('--tilt-y', `${tiltY.x}deg`);
    card.style.setProperty('--glare', String(.26 * lift.x / 14));
    card.style.setProperty('--hover-scale', String(1 + .056 * lift.x / 14));
  };
  const aim = (event?: PointerEvent) => {
    if (reducedMotion()) return;
    const usable = event && card.closest('[data-hand="hand"]') && card.dataset.spent !== 'true' && card.dataset.notNow !== 'true' && card.getAttribute('aria-pressed') !== 'true';
    const rect = card.getBoundingClientRect();
    lift.to = usable ? 14 : 0;
    tiltX.to = usable ? -12.8 * ((event.clientY - rect.top) / rect.height - .5) : 0;
    tiltY.to = usable ? 16 * ((event.clientX - rect.left) / rect.width - .5) : 0;
    if (usable) card.style.setProperty('--glare-x', `${(event.clientX - rect.left) / rect.width * 100}%`);
    frame ??= onFrame(dt => {
      lift.step(dt); tiltX.step(dt); tiltY.step(dt); draw();
      if (!card.isConnected || lift.still && tiltX.still && tiltY.still) return false;
    }, () => {
      if (reducedMotion()) { lift.snap(0); tiltX.snap(0); tiltY.snap(0); draw(); }
      frame = undefined;
    });
  };
  card.addEventListener('pointerenter', event => {
    if (!frost && event.pointerType === 'mouse' && card.closest('[data-hand="hand"]') && card.dataset.spent !== 'true' && card.dataset.notNow !== 'true') sound('tick', { volume: .28 });
  });
  aims.set(card, aim);
  card.addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse') sweep(card, event); });
  card.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') aim(event); else if (swept) sweep(card, event); });
  for (const type of ['pointerleave', 'pointercancel', 'pointerup'] as const) card.addEventListener(type, () => { dropped(); aim(); });
}

const armEffects = new WeakMap<HTMLElement, Effect>();
export function armCard(card: HTMLElement, armed: boolean) {
  armEffects.get(card)?.finish();
  if (reducedMotion() || !card.closest('[data-hand="hand"]')) return;
  if (pixel()) { poses(card, armed ? [{ y: 4 }, { y: -1 }] : [{ y: -4 }, { y: 1 }]); return; }
  const spring = new Spring(armed ? 0 : 1, 420, 26); spring.to = armed ? 1 : 0;
  const draw = () => card.style.setProperty('--arm-progress', String(spring.x));
  draw();
  armEffects.set(card, onFrame(dt => { spring.step(dt); draw(); if (!card.isConnected || spring.still) return false; },
    () => { card.style.removeProperty('--arm-progress'); armEffects.delete(card); }));
}

const sheetEffects = new WeakMap<HTMLElement, Effect>();
export function sheetMotion(panel: HTMLElement, open: boolean, close?: () => void, bounds?: DOMRectReadOnly) {
  sheetEffects.get(panel)?.finish();
  sound(open ? 'pass' : 'tick');
  if (open) pulse('light');
  const shade = panel.previousElementSibling;
  const scrim = shade instanceof HTMLElement && shade.matches('.daylight-help-shade') ? shade : undefined;
  if (open && scrim && close) {
    scrim.style.pointerEvents = 'auto';
    scrim.addEventListener('click', event => {
      const { clientX, clientY } = event;
      close();
      const menu = document.elementFromPoint(clientX, clientY)?.closest<HTMLButtonElement>('.play-opp > .kd-button:last-child');
      if (menu && !menu.closest('[inert]')) menu.click();
    });
  }
  if (!open) {
    if (reducedMotion()) return;
    const box = bounds ?? panel.getBoundingClientRect(), ghost = panel.cloneNode(true) as HTMLElement;
    ghost.hidden = false; ghost.inert = true; ghost.setAttribute('aria-hidden', 'true'); ghost.removeAttribute('id'); delete ghost.dataset.placement;
    // The copy keeps the sheet's classes: with no CSS animation it does not play the open fade or rise again (as .shell-dialog-ghost).
    ghost.style.animation = 'none';
    if (!bounds) ghost.style.translate = 'none'; // A live box already includes the pull. The stored box starts at rest.
    Object.assign(ghost.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, bottom: 'auto', right: 'auto', margin: '0', zIndex: '40', overflow: 'hidden' });
    document.body.append(ghost);
    if (sink(ghost, () => ghost.remove())) return;
    tween(180, t => { ghost.style.transform = `translateY(${t * innerHeight}px)`; ghost.style.opacity = String(1 - t); }, { curve: ease.in2, done: () => ghost.remove() });
    return;
  }
  const handle = panel.querySelector<HTMLElement>('.kd-sheet-head, .menu-head');
  if (handle && close) {
    let owner: number | null = null, start = 0, grabbedAt = 0, offset = 0, returning: Effect | undefined;
    handle.style.touchAction = 'none';
    handle.onpointerdown = event => {
      if (owner !== null || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('button')) return;
      if (returning) { returning.cancel(); returning = undefined; sheetEffects.delete(panel); }
      else sheetEffects.get(panel)?.finish();
      owner = event.pointerId; start = event.clientY; grabbedAt = offset;
      handle.setPointerCapture(event.pointerId);
    };
    handle.onpointermove = event => {
      if (event.pointerId !== owner || reducedMotion()) return;
      offset = Math.max(0, grabbedAt + event.clientY - start);
      panel.style.translate = `0 ${offset}px`;
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== owner) return;
      owner = null;
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      if (event.type === 'pointerup' && grabbedAt + event.clientY - start > 70) { close(); return; }
      if (!offset || reducedMotion()) { offset = 0; panel.style.translate = ''; return; }
      const from = offset;
      returning = tween(160, t => {
        offset = from * (1 - t); panel.style.translate = `0 ${offset}px`;
      }, { curve: ease.out3, done: () => { panel.style.translate = ''; offset = 0; returning = undefined; sheetEffects.delete(panel); } });
      sheetEffects.set(panel, returning);
    };
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = release;
  }
  if (reducedMotion() || rise(panel)) return;
  // The sheet fades in at its place, with no travel: each control takes a press at its final place from the first frame.
  const draw = (shown: number) => { panel.style.opacity = String(shown); if (scrim) scrim.style.opacity = panel.style.opacity; };
  draw(0);
  sheetEffects.set(panel, tween(ms('--dur-reduced-in'), draw, { curve: ease.lin, done: () => { panel.style.opacity = ''; if (scrim) scrim.style.opacity = ''; sheetEffects.delete(panel); } }));
}

/** Open or close the help and menu in the reading area (section 6: Exact). Closing slides a copy of the old content down. */
export function sheet(detail: HTMLElement, open: boolean) {
  if (open) {
    detail.animate(calm() ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${detail.clientHeight}px)` }, { transform: 'none' }], { duration: ms(calm() ? '--dur-reduced-in' : '--dur-sheet-in'), easing: token('--ease-out5') });
    return;
  }
  if (!detail.childElementCount) return;
  const ghost = detail.cloneNode(true) as HTMLElement;
  ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
  Object.assign(ghost.style, { position: 'absolute', left: `${detail.offsetLeft}px`, top: `${detail.offsetTop}px`, width: `${detail.offsetWidth}px`, height: `${detail.offsetHeight}px`, background: 'var(--surface-page)', zIndex: '1' });
  detail.after(ghost);
  void ghost.animate(calm() ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'none' }, { transform: `translateY(${detail.offsetHeight}px)` }], { duration: ms(calm() ? '--dur-reduced-out' : '--dur-sheet-out'), easing: token('--ease-in3'), fill: 'forwards' }).finished.then(() => ghost.remove());
}

/** The interface and board share the player's pace. Fast halves all interface times. */
const baseTimes = new Map<string, number>();
export const time = (duration: number) => duration * (root.dataset.motion === 'fast' ? .5 : 1);
export function setInterfaceMotion(pace: string, reduce: boolean) {
  const names = ['label-weight', 'arm', 'disarm', 'ring-glow', 'ring-out', 'halo', 'card-lift', 'card-travel', 'card-vanish', 'sheet-in', 'sheet-out', 'screen-in', 'screen-back', 'screen-out', 'msg-in', 'msg-out', 'shake', 'versus', 'versus-out', 'arrive', 'tag', 'tab-out', 'tab-in', 'tab-marker'];
  for (const name of [...names.map(name => `--dur-${name}`), '--ring-stagger', '--arrive-stagger', '--tag-start', '--tag-stagger']) if (!baseTimes.has(name)) baseTimes.set(name, ms(name));
  root.dataset.motion = reduce || pace === 'off' ? 'reduce' : pace;
  for (const [name, duration] of baseTimes) root.style.setProperty(name, `${time(duration)}ms`);
}

/** Lift pages hinge in opposite directions. The departing copy cannot receive input. */
export function tabChange(old: HTMLElement, page: HTMLElement, direction: number) {
  const ghost = old.cloneNode(true) as HTMLElement;
  ghost.classList.add('shell-departing'); ghost.hidden = false; ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
  ghost.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  page.before(ghost);
  const fade = calm(), angle = Math.min(1.3, S()), back = 1 + .5 * S();
  ghost.style.transformOrigin = direction > 0 ? 'left center' : 'right center';
  page.style.transformOrigin = direction > 0 ? 'right center' : 'left center';
  const out = ghost.animate(fade ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: old.style.transform || 'none', opacity: old.style.opacity || 1 }, { transform: `rotateY(${-70 * angle * direction}deg)`, opacity: 0 }], { duration: fade ? ms('--dur-reduced-out') : ms('--dur-tab-out'), easing: token('--ease-in3'), fill: 'forwards' });
  void out.finished.then(() => ghost.remove(), () => ghost.remove());
  page.animate(fade ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `rotateY(${62 * angle * direction}deg)`, opacity: 0, '--d': 3 }, { transform: 'none', opacity: 1, '--d': 1 }], { duration: fade ? ms('--dur-reduced-in') : ms('--dur-tab-in'), easing: fade ? 'linear' : linear(t => 1 + (back + 1) * (t - 1) ** 3 + back * (t - 1) ** 2) });
}

/** Native dialog state closes at once. An inert copy supplies the departure. */
document.addEventListener('kd-before-close', event => {
  const dialog = event.target as HTMLDialogElement, box = dialog.getBoundingClientRect();
  const ghost = document.createElement('div'), scrim = document.createElement('div');
  ghost.className = `${dialog.className} shell-dialog-ghost`; ghost.hidden = false; ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
  ghost.append(...[...dialog.children].map(node => node.cloneNode(true)));
  ghost.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  scrim.className = 'shell-dialog-scrim'; scrim.setAttribute('aria-hidden', 'true'); document.body.append(scrim, ghost);
  // Pixel never fades: with reduced motion the page is just gone.
  if (pixel() && calm()) { scrim.remove(); ghost.remove(); return; }
  if (dialog.dataset.starts !== undefined && hold(ghost) || sink(ghost, () => ghost.remove())) { scrim.remove(); return; }
  const duration = ms(calm() ? '--dur-reduced-out' : '--dur-sheet-out');
  scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration, fill: 'forwards' });
  void ghost.animate(calm() ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'none' }, { transform: `translateY(${innerHeight - box.top}px)` }], { duration, easing: token('--ease-in3'), fill: 'forwards' }).finished.then(() => { ghost.remove(); scrim.remove(); }, () => { ghost.remove(); scrim.remove(); });
});
