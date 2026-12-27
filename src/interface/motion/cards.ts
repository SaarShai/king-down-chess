/**
 * The cards of your hand in Pixel. They are dealt when a match opens, and a played card shows what it does: it burns, it
 * freezes and breaks, or it tips off the table. The button of the card has its final place and state from the first frame;
 * everything here lies over it, catches no touch, and any touch ends it.
 */
import type { CardName } from '../../rules/rules';
import { shortCardSound } from '../../render/lands/card-way';
import { onDrama } from '../play/drama';
import { held, onTouch, pixel, poses, second, settle, still, unit, whole } from './play';
import { POSE, STEP } from './times';
import './cards.css';

export type Ending = 'burn' | 'freeze' | 'fall' | 'rise' | 'turn' | 'light';
const HOT: readonly CardName[] = ['Strike', 'Burn', 'FireStarter', 'Firewall', 'FirewallB', 'EarthQuake', 'EarthQuakeB', 'Curse', 'Sacrifice', 'Rage', 'RageB', 'DeathTouch', 'Darkness'];
const COLD: readonly CardName[] = ['Freeze', 'IceWall', 'GiftRing'], HIGH: readonly CardName[] = ['Flight', 'CrashLanding', 'SkyLift', 'Leap', 'Vault'];
const CHANGE: readonly CardName[] = ['Control', 'Mimic', 'Mirror', 'MirrorB', 'Morph', 'MorphB', 'MorphP', 'MorphS'], GOOD: readonly CardName[] = ['Salvation', 'Rescue', 'HolyLight', 'Mercy', 'Growth', 'GrowthB', 'Spawn', 'SpawnK', 'Spawn2', 'SpawnK2'];
/** What a card does when it is spent: the same thing as on the board. A card that sends a piece on its way tips off the table. */
export const endingOf = (name: CardName): Ending => HOT.includes(name) ? 'burn' : COLD.includes(name) ? 'freeze' : second() ? 'fall' : HIGH.includes(name) ? 'rise' : CHANGE.includes(name) ? 'turn' : GOOD.includes(name) ? 'light' : 'fall';

type Pen = CanvasRenderingContext2D;
/** One art pixel is two pixels of the canvas, as in the pictures of the cards. */
const even = (n: number) => Math.round(n / 2) * 2;
const rough = (a: number, b: number) => ((a * 7 + b * 13 + a * b * 5) % 8) / 8;
const sheet = (width: number, height: number) => { const made = document.createElement('canvas'); made.width = width; made.height = height; return made; };
const fill = (pen: Pen, color: string, x: number, y: number, w: number, h: number) => { pen.fillStyle = color; pen.fillRect(even(x), even(y), even(w), even(h)); };

/** How much of the card is left in each pose of the fire; at 0 only the embers fly. */
export const LEFT = [.92, .74, .54, .34, .16, 0];
/** The fire eats the card from the top down and stays in its slot: the flames stand on what is left, and nothing hangs in the air. */
function burn(pen: Pen, face: HTMLCanvasElement, i: number) {
  if (second()) { burnUp(pen, face, i); return; }
  const { width: w, height: h } = face, left = LEFT[i];
  pen.beginPath(); pen.rect(0, 0, w, h); pen.clip();
  for (let x = 0; x < w; x += 4) {
    const n = x / 4, wide = Math.min(4, w - x), y = Math.max(0, Math.min(h, even(h * (1 - left) + (rough(n, i) - .5) * 12))), tongue = 12 + rough(n + 3, i + 2) * 20;
    if (left) pen.drawImage(face, x, y, wide, h - y, x, y, wide, h - y);
    // The last pose is a low row of flames on the wood.
    for (const [color, high] of [['#33170e', tongue + 2], ['#c8401f', tongue], ['#f0a43e', tongue * .62], ['#ffe48a', tongue * .28]] as const) fill(pen, color, x, y - high * (left ? 1 : .5), wide, high * (left ? 1 : .5));
    if (left) fill(pen, '#33170e', x, y, wide, 4);
  }
  for (let n = 0; n < 5; n++) fill(pen, n % 2 ? '#ffe48a' : '#f0a43e', w * (.1 + .19 * n) + (rough(n, i) - .5) * 12, h * (1 - left) - 30 - 26 * rough(n + 1, 3) - 6 * i, 4, 4);
}
function burnUp(pen: Pen, face: HTMLCanvasElement, i: number) {
  const { width: w, height: h } = face, left = LEFT[i];
  if (left) for (let x = 0; x < w; x += 4) {
    const n = x / 4, wide = Math.min(4, w - x), y = Math.max(4, Math.min(h, even(h * left + (rough(n, i) - .5) * 12))), tongue = 10 + rough(n + 3, i + 2) * 16;
    pen.drawImage(face, x, 0, wide, y, x, 0, wide, y);
    for (const [color, from] of [['#33170e', tongue + 2], ['#c8401f', tongue], ['#f0a43e', tongue * .62], ['#ffe48a', tongue * .28]] as const) fill(pen, color, x, y - from, wide, from);
    fill(pen, '#33170e', x, y, wide, 2);
  }
  for (let n = 0; n < 5; n++) fill(pen, n % 2 ? '#ffe48a' : '#f0a43e', w * (.1 + .19 * n) + (rough(n, i) - .5) * 12, h * left - 22 - 26 * rough(n + 1, 3) - 5 * i, i > 4 ? 2 : 4, i > 4 ? 2 : 4);
}

/** The middle of each piece of the broken card, as parts of its width and height. */
const SHARDS = [[.18, .24], [.68, .16], [.46, .55], [.14, .84], [.86, .72]] as const;
const FROST = [.3, .72], CRACK = 2;
const shard = (x: number, y: number) => SHARDS.reduce((best, [sx, sy], n) => { const d = Math.hypot(x - sx, y - sy); return d < best.d ? { n, d } : best; }, { n: 0, d: 9 }).n;
function freeze(pen: Pen, face: HTMLCanvasElement, i: number) {
  const { width: w, height: h } = face, age = i - CRACK, reach = FROST[i] ?? 2;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const near = (x / w + y / h) / 2 + rough(x / 4, y / 4) * .12, own = shard(x / w, y / h), wide = Math.min(4, w - x), high = Math.min(4, h - y);
    const [sx] = SHARDS[own], fall = Math.max(0, age), dx = even((sx - .5) * 14 * fall), dy = even(fall * fall * (5 + 4 * rough(own, 3)));
    pen.drawImage(face, x, y, wide, high, x + dx, y + dy, wide, high);
    if (near >= reach) continue;
    pen.globalAlpha = .7; fill(pen, '#bfe6ff', x + dx, y + dy, wide, high); pen.globalAlpha = 1;
    if (age < 0 && near > reach - .07) fill(pen, '#f4fcff', x, y, wide, high);
    if (age >= 0 && (shard((x + 4) / w, y / h) !== own || shard(x / w, (y + 4) / h) !== own)) fill(pen, age ? '#f4fcff' : '#1d4f7a', x + dx, y + dy, wide, high);
  }
}

/** It hops, tips to the right and goes over the edge: a turn is drawn as steps of whole art pixels. */
const TIP = [[-8, 0], [0, .1], [20, .22], [56, .34], [108, .44], [176, .5]] as const;
function fall(pen: Pen, face: HTMLCanvasElement, i: number) {
  const { width: w, height: h } = face, [drop, slope] = TIP[i];
  for (let x = 0; x < w; x += 4) pen.drawImage(face, x, 0, 4, h, x, even(drop + (x - w / 2) * slope), 4, h);
}
/** Flight: it crouches and shoots up, behind the scroll that hangs over the hand. `roof` is the room up to there. */
const RISE = [8, -14, -52, -116, -200], AIR = 20;
let roof = 0;
function rise(pen: Pen, face: HTMLCanvasElement, i: number) {
  const { width: w, height: h } = face, y = RISE[i] ?? -400;
  pen.beginPath(); pen.rect(-AIR, -roof, w + 2 * AIR, h + roof + 40); pen.clip();
  pen.drawImage(face, 0, y);
  // The air under it: three lines that get shorter.
  if (i) for (let n = 0; n < 3; n++) { const long = Math.max(0, 76 - 14 * i) - 16 * (n % 2), from = Math.min(h - 8, h + y + 12); if (long > 0) fill(pen, n % 2 ? '#ffe48a' : '#fffbe9', w * (.2 + .3 * n), Math.max(-roof, from), 4, Math.min(long, h - from)); }
}
const back = typeof Image === 'undefined' ? undefined : new Image();
/** Control, Mimic, Mirror, Morph: it turns over, and another card seems to lie there; then it turns out of sight. */
const TURN = [[.7, 0], [.14, 0], [.7, 1], [1, 1], [.5, 1], [.1, 1]] as const;
function turn(pen: Pen, face: HTMLCanvasElement, i: number) {
  const { width: w, height: h } = face, [part, over] = TURN[i], wide = Math.max(6, even(w * part)), x = even((w - wide) / 2), hop = part < .3 ? 6 : i === 3 ? 0 : 2;
  if (over && back?.naturalWidth) { fill(pen, '#33170e', x, -hop, wide, h); if (wide > 12) { fill(pen, '#fce6c9', x + 2, 2 - hop, wide - 4, h - 4); pen.drawImage(back, x + 4, 4 - hop, wide - 8, h - 8); } } else pen.drawImage(face, x, -hop, wide, h);
  // The edge that comes round catches the light.
  if (part < 1) fill(pen, '#fffbe9', over ? x : x + wide - 4, -hop, 4, h);
}
/** Salvation, Rescue: it goes up in light, from its foot. */
const LIT = [1.2, .82, .58, .34, .1, -.3];
function light(pen: Pen, face: HTMLCanvasElement, i: number) {
  const { width: w, height: h } = face, left = LIT[i];
  pen.beginPath(); pen.rect(0, -roof, w, h + roof); pen.clip();
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const near = y / h + (rough(x / 4, y / 4) - .5) * .3 - left, wide = Math.min(4, w - x), high = Math.min(4, h - y);
    if (near < 0) { pen.drawImage(face, x, y, wide, high, x, y, wide, high); if (near > -.12) fill(pen, near > -.06 ? '#fffbe9' : '#ffe48a', x, y, wide, high); }
    else if (near < .5 && rough(x / 4 + 3, y / 4 + 5) > .8) fill(pen, near < .25 ? '#fffbe9' : '#facd61', x, y - near * 90, 4, 4);
  }
}
export const ENDINGS: Readonly<Record<Ending, { draw: typeof burn; poses: number }>> = {
  burn: { draw: burn, poses: LEFT.length }, freeze: { draw: freeze, poses: CRACK + 5 }, fall: { draw: fall, poses: TIP.length },
  rise: { draw: rise, poses: RISE.length }, turn: { draw: turn, poses: TURN.length }, light: { draw: light, poses: LIT.length },
};

/** The card as it looks in the hand: parchment, dark edge, its picture and its name. `k`: CSS pixels in one pixel of the canvas. */
function faceOf(card: HTMLElement, k: number): HTMLCanvasElement {
  const box = card.getBoundingClientRect(), w = even(box.width / k), h = even(box.height / k), face = sheet(w, h), pen = face.getContext('2d')!;
  const at = (node: Element) => { const r = node.getBoundingClientRect(); return { x: (r.left - box.left) / k, y: (r.top - box.top) / k, w: r.width / k, h: r.height / k }; };
  pen.imageSmoothingEnabled = false;
  fill(pen, '#33170e', 2, 0, w - 4, h); fill(pen, '#33170e', 0, 2, w, h - 4);
  fill(pen, '#fce6c9', 2, 2, w - 4, h - 4); fill(pen, '#fff3e0', 2, 2, w - 4, 2); fill(pen, '#e0c09a', 2, h - 6, w - 4, 4);
  const picture = card.querySelector('img'), label = card.querySelector('[data-button-label]');
  if (picture?.naturalWidth) {
    const p = at(picture), size = Math.max(p.w / picture.naturalWidth, p.h / picture.naturalHeight), dw = picture.naturalWidth * size, dh = picture.naturalHeight * size;
    pen.save(); pen.beginPath(); pen.rect(4, 4, w - 8, Math.min(p.y + p.h, label ? at(label).y : h) - 4); pen.clip();
    pen.drawImage(picture, Math.round(p.x + (p.w - dw) / 2), Math.round(p.y + (p.h - dh) / 2), Math.round(dw), Math.round(dh)); pen.restore();
  }
  pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillStyle = '#33170e'; pen.scale(1 / k, 1 / k);
  for (const word of label?.querySelectorAll('span') ?? []) { const r = at(word); pen.font = getComputedStyle(word).font; pen.fillText(word.textContent ?? '', Math.round((r.x + r.w / 2) * k), Math.round((r.y + r.h / 2) * k)); }
  return face;
}

/** The place of a card at rest in the hand, inside the match. Its lift is a transform, so its layout place does not have it. */
function placeOf(card: HTMLElement, screen: HTMLElement) {
  const hand = card.parentElement!, a = hand.getBoundingClientRect(), b = screen.getBoundingClientRect();
  return { left: a.left - b.left + card.offsetLeft, top: a.top - b.top + card.offsetTop, width: card.offsetWidth, height: card.offsetHeight, foot: b.height };
}
function put(kind: string, screen: HTMLElement, box: { left: number; top: number; width: number; height: number }) {
  const part = document.createElement('div');
  part.className = kind; part.setAttribute('aria-hidden', 'true');
  for (const side of ['left', 'top', 'width', 'height'] as const) part.style[side] = `${box[side]}px`;
  screen.append(part);
  return part;
}

/** All poses are drawn once, side by side, and the strip steps through them: no timer, and each pose can be shown alone. */
function spend(card: HTMLElement, screen: HTMLElement, ending: Ending, place = placeOf(card, screen), size = 1, look = faceOf): HTMLElement | undefined {
  const k = unit() / 2 * size, { draw, poses: count } = ENDINGS[ending], SIDE = 16, OVER = 40;
  let face: HTMLCanvasElement;
  try { face = look(card, unit() / 2); } catch { return; }
  const over = screen.querySelector('.match-scroll')?.getBoundingClientRect(), gap = size < 1 ? 999 : over ? place.top + screen.getBoundingClientRect().top - over.bottom : 0;
  roof = gap > 0 ? Math.min(OVER, even(gap / k)) : 0;
  const wide = face.width + 2 * SIDE, tall = Math.max(face.height + OVER, Math.min(face.height + OVER + 180, Math.floor((place.foot - place.top) / k) + OVER)), strip = sheet(wide * count, tall), pen = strip.getContext('2d')!;
  pen.imageSmoothingEnabled = false;
  for (let i = 0; i < count; i++) {
    pen.save(); pen.beginPath(); pen.rect(i * wide, 0, wide, tall); pen.clip(); pen.translate(i * wide + SIDE, OVER); draw(pen, face, i); pen.restore();
  }
  const box = put('motion-spend', screen, { left: place.left - SIDE * k, top: place.top - OVER * k, width: wide * k, height: tall * k });
  strip.style.width = `${strip.width * k}px`; strip.style.height = `${tall * k}px`; box.append(strip);
  const forget = onTouch(() => settle(strip));
  held(strip, Array.from({ length: count }, (_, i) => ({ translate: `${-i * wide * k}px 0` })), { done: () => { forget(); box.remove(); } });
  return box;
}

const BACK = '/ui/pixel-art/card-back.webp';
/** Each card comes from the right edge of the hand with its back up, turns over in one thin pose and lands. */
function deal(hand: HTMLElement, screen: HTMLElement): void {
  const cards = [...hand.querySelectorAll<HTMLElement>(':scope > .play-card')], u = unit(), edge = hand.getBoundingClientRect().right - screen.getBoundingClientRect().left;
  const moving: Element[] = [], forget = onTouch(() => moving.forEach(part => settle(part)));
  let left = cards.length;
  cards.forEach((card, i) => {
    const place = placeOf(card, screen), back = put('motion-back', screen, place), far = edge - place.left, wait = i * POSE / STEP, thin = 5 * u;
    back.style.backgroundImage = `url("${BACK}")`;
    const at = (part: number): Keyframe => ({ visibility: 'visible', width: `${place.width}px`, translate: `${Math.round(far * part / u) * u}px 0` });
    const none = { visibility: 'hidden', width: `${place.width}px`, translate: '0 0' }, edgeOn = { visibility: 'visible', width: `${thin}px`, translate: `${Math.round((place.width - thin) / 2 / u) * u}px 0` };
    const until = Array.from({ length: wait }, () => none), face = Array.from({ length: wait + 4 }, () => ({ opacity: 0, translate: '0 0' }));
    moving.push(back, card);
    held(back, [...until, at(.55), at(.15), at(0), edgeOn, none, none], { beat: STEP, done: () => back.remove() });
    held(card, [...face, { opacity: 1, translate: `0 ${-3 * u}px` }, { opacity: 1, translate: `0 ${u}px` }], { beat: STEP, channel: 'deal', done: () => { if (!--left) forget(); } });
  });
}

/** His card as deal.ts shows it: the picture over all of it, and its name on a dark band. */
function hisFace(item: HTMLElement, k: number, picture: HTMLImageElement): HTMLCanvasElement {
  const box = item.getBoundingClientRect(), w = even(box.width / k), h = even(box.height / k), face = sheet(w, h), pen = face.getContext('2d')!, title = item.querySelector('b')!;
  pen.imageSmoothingEnabled = false;
  fill(pen, '#33170e', 0, 0, w, h); fill(pen, '#ffd67d', 2, 2, w - 4, h - 4);
  const size = Math.max((w - 8) / picture.naturalWidth, (h - 8) / picture.naturalHeight), dw = picture.naturalWidth * size, dh = picture.naturalHeight * size;
  pen.save(); pen.beginPath(); pen.rect(4, 4, w - 8, h - 8); pen.clip(); pen.drawImage(picture, (w - dw) / 2, (h - dh) / 2, dw, dh); fill(pen, '#0a181f', 4, h * .68, w - 8, h * .32); pen.restore();
  pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillStyle = '#fff2c8'; pen.scale(1 / k, 1 / k); pen.font = getComputedStyle(title).font;
  pen.fillText(title.textContent ?? '', Math.round(w * k / 2), Math.round(h * k * .83));
  return face;
}
/** The rival plays a card: it comes out of his hand with its back up and turns over; when its time is over it ends as yours do. `from` is the middle of his card. The answer lets it go. */
export function hisCard(item: HTMLElement, table: HTMLElement, from: { x: number; y: number }, art: string, name: CardName): (() => void) | undefined {
  if (!pixel() || still() || second()) return;
  const u = unit(), box = item.getBoundingClientRect(), field = table.getBoundingClientRect(), picture = new Image(), step = (n: number) => Math.round(n / u) * u;
  picture.src = art; item.dataset.drawn = ''; item.querySelector<HTMLElement>('span')!.style.backgroundImage = `url("${art}")`; // the drawn picture, not the painted one
  const far = { x: from.x - box.left - box.width / 2, y: from.y - box.top - box.height / 2 }, at = (part: number, wide = 1, up = 0): Keyframe => ({ transform: `translate(${step(far.x * part)}px, ${step(far.y * part) - up * u}px) scaleX(${wide})` });
  held(item, [at(.8, .5), at(.4, .8), at(.1), at(0, .7, 2), at(0, .14, 3), at(0, .7, 2), at(0, 1, 1), at(0, 1, -1)], { beat: STEP });
  const show = table.dataset.sword !== 'hand' ? shortCardSound(true) : undefined;
  for (const side of item.children) held(side, Array.from({ length: 5 }, () => ({ opacity: 0 })), {
    beat: STEP, done: arrived => { if (arrived && side === item.firstElementChild && item.isConnected) show?.(); },
  });
  return () => {
    if (!picture.naturalWidth || still()) return;
    const place = { left: whole(box.left - field.left), top: whole(box.top - field.top), width: box.width, height: box.height, foot: field.height };
    spend(item, table, endingOf(name), place, 1, (card, k) => hisFace(card, k, picture))?.setAttribute('data-his', '');
  };
}

let screen: HTMLElement | undefined, forgetWait = () => {};
const played: HTMLElement[] = [];
const handOf = () => screen?.isConnected ? screen.querySelector<HTMLElement>('.play-own > .play-hand') : null;

/** The cards wait until the kings have met and the window of the match is open. A touch before that shows them at once. */
onDrama('matchStart', ({ resumed, over, arranging }) => {
  forgetWait(); played.length = 0;
  const table = screen, hand = handOf();
  if (!table || !hand || resumed || over || arranging || !pixel() || still() || !table.hasAttribute('data-log')) return;
  hand.dataset.undealt = '';
  const since = performance.now(), forget = onTouch(() => stop());
  const look = setInterval(() => {
    const ready = !document.querySelector(second() ? '[data-meets], [data-door]' : '[data-meets], [data-door], .play-versus') && getComputedStyle(hand).visibility === 'visible' && table.querySelector<HTMLElement>('.play-board-host')?.style.visibility !== 'hidden';
    if (ready || !hand.isConnected || performance.now() - since > 15000) { stop(); if (ready && hand.isConnected) deal(hand, table); }
  }, STEP);
  const stop = forgetWait = () => { clearInterval(look); forget(); delete hand.dataset.undealt; forgetWait = () => {}; };
});
/** The card that is up is the card that is played. A card that the finger carried to its square has left the hand already. */
onDrama('cardPlayed', ({ yours, staged, name, to, targets }) => {
  const card = yours && staged && handOf()?.querySelector<HTMLElement>(':scope > .play-card[aria-pressed=true]');
  if (!card || !screen) return;
  played.push(card);
  if (!pixel() || still()) return;
  const stands = card.dataset.carried === undefined && getComputedStyle(card).visibility === 'visible';
  if (stands) spend(card, screen, endingOf(name));
  else if (card.dataset.carried === '' && !second()) {
    // The finger let go of it over its square: it ends there, at half its size, as it ends in the hand.
    const square = screen.querySelector(`.play-square[data-square="${targets[0] ?? to}"]`)?.getBoundingClientRect(), field = screen.getBoundingClientRect(), wide = card.offsetWidth / 2, high = card.offsetHeight / 2;
    if (!square) return;
    spend(card, screen, endingOf(name), { left: whole(square.left + square.width / 2 - wide / 2 - field.left), top: whole(square.top + square.height * .6 - high - field.top), width: wide, height: high, foot: field.height }, .5);
    card.dataset.carried = 'ended';
  }
});
onDrama('undo', ({ yours, cast }) => {
  const card = yours && cast?.kind === 'card' ? played.pop() : undefined;
  if (!card?.isConnected || !pixel()) return;
  poses(card, [{ y: 20 }, { y: 5 }]);
});
onDrama('handOver', () => { played.length = 0; });

export function watchCards(match: HTMLElement): void {
  screen = match;
  if (pixel() && !still() && back) back.src = BACK;
}
