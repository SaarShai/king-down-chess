/**
 * Rematch: the two kings change sides before your eyes. They stand as they stood in the last match, each turns round and
 * faces the other in his new colour, and VS lands between them. The new match opens out of VS.
 */
import type { Color } from '../../rules/engine';
import { onDrama } from '../play/drama';
import { door } from './door';
import { held, onTouch, pixel, poses, second, settle, still, unit, type Pose } from './play';
import { drawn } from './screens';
import { STEP } from './times';
import './versus.css';

/** The last two matches that differ, the newest first: the new match may have told its start already when its kings meet. */
let seen: { you: Color; kings: string }[] = [];
onDrama('matchStart', ({ you, kings }) => { const now = { you, kings: [...kings].sort().join() }; if (seen[0]?.you !== you || seen[0].kings !== now.kings) seen = [now, ...seen].slice(0, 2); });

/** `sides`: you, then the rival. `crowns`: their crowns, apart from their pictures. False: the page keeps its own way. */
export function facing(card: HTMLElement, sides: readonly HTMLElement[], crowns: readonly HTMLElement[], word: HTMLElement, you: Color, kings: readonly string[]): boolean {
  if (!pixel() || still() || second() || crowns.length < 2) return false;
  const u = unit(), pair = [...kings].sort().join(), last = seen.find(match => match.you !== you || match.kings !== pair), swaps = !!last && last.you !== you && last.kings === pair;
  card.dataset.turns = '';
  // One picture for each king, with his crown on.
  for (const crown of crowns) crown.remove();
  const bodies = sides.map(side => side.querySelector<HTMLImageElement>('.king-portrait')!), labels = sides.map(side => [...side.querySelectorAll<HTMLElement>('.vs-king, .vs-power, .vs-who')]);
  for (const body of bodies) body.src = body.src.replace('/pixel-art/bare-king-', '/pixel/king-');
  // As he stood in the last match: the same king in the other colour.
  const before = swaps ? bodies.map(body => { const old = body.cloneNode() as HTMLImageElement; old.src = body.src.replace(/-([wb])\.webp$/, (_, side) => `-${side === 'w' ? 'b' : 'w'}.webp`); old.setAttribute('aria-hidden', 'true'); return old; }) : [];
  const unseen = [...bodies, word, ...labels.flat()], moving = new Set<Element>();
  for (const part of unseen) part.style.visibility = 'hidden';
  const end = () => { forget(); for (const part of unseen) part.style.removeProperty('visibility'); for (const part of moving) settle(part); for (const old of before) old.remove(); };
  const forget = onTouch(end), go = (part: Element, list: readonly Pose[], delay = 0) => { moving.add(part); poses(part, list, { beat: STEP, delay: delay * STEP }); };
  const wait = (part: Element, steps: number, then: Keyframe[] = []) => { moving.add(part); held(part, [...Array.from({ length: steps }, () => ({ visibility: 'hidden' })), ...then], { beat: STEP, channel: 'turn' }); };
  const thin = (part: number, up = 0): Keyframe => ({ visibility: 'visible', transform: `translateY(${-up * u}px) scaleX(${part})` });
  void Promise.all([...bodies, ...before].map(drawn)).then(() => {
    if (!card.isConnected || !unseen[0].style.visibility) return;
    for (const part of unseen) part.style.removeProperty('visibility');
    const turns = swaps ? 7 : 0;
    bodies.forEach((body, i) => {
      const side = i ? 1 : -1, late = i * 2;
      if (swaps) {
        const old = before[i]; body.before(old); moving.add(old);
        held(old, [...Array.from({ length: turns + late - 2 }, () => ({ visibility: 'visible' })), thin(.72, 2), thin(.16, 4)], { beat: STEP, channel: 'turn', done: () => old.remove() });
        wait(body, turns + late, [thin(.16, 4), thin(.72, 3), thin(1, 2), thin(1, -1), thin(1, -1)]);
      } else go(body, [{ x: side * 74 }, { x: side * 40, y: -2 }, { x: side * 16 }, { x: side * 4, y: -2 }, { x: side * -1 }, { x: side * -1 }]);
      labels[i].forEach((label, n) => { const at = turns + 7 + late + n * 2; wait(label, at); go(label, [{ y: 5 }, { y: -3 }, { y: -2 }, { y: 1 }], at); });
    });
    const lands = turns + 6;
    wait(word, lands); go(word, [{ y: -26 }, { y: -10 }, { y: 2 }, { y: 2 }, { y: -1 }], lands);
    for (const part of bodies) { moving.add(part); poses(part, [{ y: 1 }, { y: 1 }], { beat: STEP, delay: (lands + 2) * STEP, rest: true, channel: 'knock' }); }
  });
  return true;
}
/** The match opens out of VS. False: the page keeps its own way. `done` runs when the way is over, or at a touch. */
export function opens(card: HTMLElement, word: HTMLElement, done: () => void): boolean {
  if (!pixel() || still() || second()) return false;
  void door(card, word, true).then(done);
  return true;
}
