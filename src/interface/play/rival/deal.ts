import { hasDecree } from '../cast';
import { cardPicture } from '../card-picture';
import type { DramaCast } from '../drama';
import { displayBox, face, present, timing, type Offer } from './card-play';
import { hisCard } from '../../motion/cards';
import type { CardName } from '../../../rules/rules';
import './deal.css';

export function hand(table: HTMLElement, point: (square: number) => (() => void) | undefined, palm: HTMLImageElement | null) {
  const root = table.querySelector<HTMLElement>('.rival-seat');
  // The portrait can fail to load before this module arrives.
  if (!root) return;
  const stance = root.querySelector<HTMLElement>('.rival-stance')!;
  const fan = table.querySelector<HTMLElement>('.play-rival-cards')!;
  const labels = table.querySelectorAll<HTMLElement>('.play-opponent-group > :is(strong, .play-power)');
  const thumb = [...fan.querySelectorAll<HTMLElement>('.play-rival-mark')];
  for (const mark of thumb) mark.style.setProperty('background-image', mark.style.backgroundImage, 'important');
  const style = document.documentElement.dataset;
  const quiet = () => style.motion === 'reduce' || table.hasAttribute('data-symbols') || style.boardStyle === 'pixel';
  if (palm) {
    palm.alt = ''; palm.className = 'rival-deal';
    root.append(palm);
  }
  let offer: Offer | undefined, clear = () => {};
  const show = (play: DramaCast) => {
    clear();
    const card = face(play);
    if (!card || document.hidden || !table.dataset.rival || !root.isConnected) return;
    const picture = cardPicture(card.art);
    const source = thumb.find(el => el.style.backgroundImage.includes(picture) && el.dataset.spent !== 'true') ?? fan;
    const from = source.getBoundingClientRect(), king = root.getBoundingClientRect(), field = table.getBoundingClientRect();
    const rail = root.parentElement!.getBoundingClientRect();
    const wide = table.dataset.form === 'wide';
    const box = displayBox(king, rail, wide);
    if (box.width < 60 || box.height < 28) return;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const item = document.createElement('span');
    item.className = 'rival-card';
    item.setAttribute('aria-hidden', 'true');
    const image = document.createElement('span'), title = document.createElement('b');
    image.style.backgroundImage = 'url("/' + card.art + '"),url("' + picture + '")';
    const short = box.width < 120 || box.height < 55;
    if (short || card.title.length > 12) item.dataset.short = '';
    title.textContent = short && play.via ? 'Mirror' : card.title;
    item.append(image, title);
    Object.assign(item.style, { left: box.x - field.x + 'px', top: box.y - field.y + 'px',
      width: box.width + 'px', height: box.height + 'px', fontSize: short ? '15px' : Math.min(25, Math.max(14, box.width / Math.max(7, card.title.length * .84))) + 'px' });
    const square = (s: number) => table.querySelector<HTMLElement>(`.play-square[data-square="${s}"]`)?.getBoundingClientRect();
    const actor = square(play.from), target = square(play.targets[0] ?? play.to);
    const board = table.querySelector<HTMLElement>('.play-board')!.getBoundingClientRect();
    const painting = style.boardStyle === 'paper' && hasDecree(play.name) && !!actor;
    const rate = style.motion === 'fast';
    const { boardAt, hold, landing, duration } = timing(painting, rate);
    const actions: Animation[] = [];
    let fold: (() => void) | undefined;
    const stop = new AbortController();
    const still = quiet();
    let ends: (() => void) | undefined;
    const expiry = still ? window.setTimeout(() => { ends?.(); clear(); }, 1120) : undefined;
    clear = () => {
      offer = undefined;
      fold?.();
      clearTimeout(expiry);
      stop.abort();
      for (const action of actions.splice(0)) action.cancel();
      item.remove();
      clear = () => {};
    };
    table.append(item);
    const listen = (skip: () => void) => {
      const opts = { capture: true, signal: stop.signal };
      table.addEventListener('pointerdown', skip, opts);
      table.addEventListener('keydown', skip, opts);
      document.addEventListener('visibilitychange', skip, opts);
      window.addEventListener('resize', skip, opts);
    };
    if (still) {
      item.dataset.still = '';
      ends = hisCard(item, table, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, picture, (play.via ?? play.name) as CardName);
      listen(clear);
      return;
    }
    item.style.opacity = '0';
    const gesture = (el: Element, keys: Keyframe[], fill: FillMode = 'none') => {
      const action = el.animate(keys, { duration, fill });
      actions.push(action);
      return action;
    };
    let hand: Animation | undefined, cover: Animation | undefined;
    if (palm?.naturalWidth) {
      hand = gesture(palm, [
        { opacity: 1, transform: 'translate(4%, 12%) scale(.94)' },
        { transform: 'none', offset: .103 },
        { transform: 'none', offset: hold / duration },
        { transform: 'translate(-3%, 4%) rotate(-5deg) scale(1.045)', offset: .69 },
        { opacity: 1, transform: 'none' },
      ], 'forwards');
      cover = gesture(stance, [{ opacity: 0 }, { opacity: 0 }], 'forwards');
    }
    for (const el of labels) gesture(el, [{ opacity: 1 }, { opacity: 0, offset: .06 }, { opacity: 0, offset: .84 }, { opacity: wide ? 0 : 1 }], 'forwards');
    const startX = from.x + from.width / 2 - x, startY = from.y + from.height / 2 - y;
    const mid = board.y + board.height / 2;
    const endX = (painting ? board.x + board.width / 2 : target ? target.x + target.width / 2 : x) - x;
    const endY = (painting ? mid + (actor.y + actor.height / 2 < mid - board.height / 8 ? .29 : -.35) * board.height
      : target ? target.y + target.height / 2 : y) - y;
    const endScale = (painting ? board.width * .34 : (target?.width ?? 32) * .52) / box.width;
    const lift = (a: number, b: number, scale: number, angle: number, flip = 0) =>
      `translate3d(${a}px,${b}px,0) perspective(600px) scale(${scale}) rotate(${angle}deg) rotateY(${flip}deg)`;
    const away = (hold + (landing - hold) * .51) / duration;
    gesture(item, [
      { transform: lift(startX, startY, .19, 14, -180), opacity: 1 },
      { transform: lift(startX * .44, 4, .55, 6, -90), offset: .045 },
      { transform: lift(0, 0, 1.03, -2), offset: .12 },
      { transform: 'none', offset: .183 },
      { transform: 'none', offset: hold / duration },
      { transform: lift(endX * (wide ? .34 : .06), endY * .56, .42, wide ? -22 : 15, -35), opacity: 1, offset: away },
      { transform: lift(endX, endY, endScale, 0, painting ? -66 : 0), opacity: .9, offset: boardAt / duration },
      { transform: lift(endX, endY, endScale, 0, painting ? -76 : 0), opacity: 0, offset: landing / duration },
      { opacity: 0 },
    ]);
    gesture(image, [{ opacity: 0 }, { opacity: 0, offset: .044 }, { opacity: 1, offset: .046 }, { opacity: 1 }]);
    gesture(title, [{ opacity: 0 }, { opacity: 0, offset: .044 }, { opacity: 1, offset: .06 }, { opacity: 1, offset: hold / duration }, { opacity: 0, offset: away }, { opacity: 0 }]);
    // The board owns the end of the gesture, even for a long strike or an interrupted cast.
    offer = present(boardAt, () => style.motion === 'normal' && !quiet(), clear, listen, () => {
      fold = point(play.targets[0] ?? play.to);
      if (fold) { hand?.cancel(); cover?.cancel(); }
    });
  };
  return { show, take() { const next = offer; offer = undefined; return next; }, leave() { clear(); palm?.remove(); } };
}
