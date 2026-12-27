import type { Offer } from '../../interface/play/rival/card-play';
import type { Played } from './card-flight';

/** The door between the match and the flight of a card (card-flight.ts). That module comes with the painted board, so the match asks here and nothing flies without it. */
type Way = (game: HTMLElement, played: Played) => Offer | undefined;
let way: Way | undefined;
let lift: (() => void) | undefined;
export function setCardWay(next: Way | undefined, pickup?: () => void): void { way = next; lift = pickup; }
export function playCardLift(): boolean {
  if (!lift) return false;
  lift();
  return true;
}
export const flyCard: Way = (game, played) => way?.(game, played);

// The compact hand uses the two ends of its own gesture. Keep audio code out of the Home import.
let shortSound: typeof import('../pixel/movement-sound').shortCardSound | undefined;
export function setShortCardSound(start: typeof shortSound) { shortSound = start; }
export function shortCardSound(reveal = false) { return shortSound?.(reveal); }
