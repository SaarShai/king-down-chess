/**
 * The card detectors (SPEC 3.3): one `Detector` for each of the 36 cards of `CARDS_LIST`.
 *
 * `direct` reads data only: the executed move carries the card's tag (`TAG_POWER` maps the tag to the
 * card), no `via` is set, and the mover holds an unplayed copy of the card as the engine counts it
 * (`heldCount`, `cardAt` and the played bits of `Position.used`). A move with `via` makes the Mirror
 * card active, not the copied card (SPEC 10 decision 4): Mirror fires on `via: 'mirror'`, MirrorB on
 * `via: 'mirrorb'`. A side with no hand plays a king power, never a card (decision 5).
 *
 * `off` removes the card for the intercept test. It acts in one of two ways, in this order:
 * 1. Standing effect. When the position holds an effect that one of the card's played copies left,
 *    `off` clears that effect and keeps the rules. This is the ply where the effect bites:
 *    - Freeze, IceWall, Firewall: the mark of the kind (no ward; ward; ward and all) in the slot of a
 *      side with a hand and a played copy. On that side's free ply (`markFree`) the `free` flag goes too.
 *    - Haste, Rage, RageB, Rally: the follow-up (`haste` with `rage` absent, 1, 2, 3) of the side to
 *      move with a played copy: `haste` and `rage` are cleared.
 *    - GrowthB: the free ply after the draw (`free` with no live own mark), and the draws below.
 *    - Growth, GrowthB: the drawn cards (`drawn[s]` > 0) of a side with a played copy: `drawn[s]`
 *      becomes 0 and the played bits of the drawn cards go.
 *    - Rescue: the own mark of a side with a played Rescue (and `free` on its free ply).
 *    - Mirror, MirrorB: every effect above of a side with a played Mirror (MirrorB) copy, because a
 *      copy leaves the copied card's bit clear (MirrorB) or the copier may not hold it (Mirror).
 * 2. Hand. Else, while a side holds an unplayed copy (dealt or drawn: SPEC 13 note 4, "hand means
 *    hand"), `off` removes every held copy of the card from both sides: the dealt hand and the drawn
 *    part of the pile. A copy that sits only in the undrawn pile stays; it is not in the hand, so it
 *    gives no off switch. Both sides, because the product deal gives both sides one hand. The played
 *    bits and `drawn` are re-indexed; a side with no hand keeps its power use count. A field that
 *    hangs on deck membership goes only when the removal ends its last reader: `last` when the last
 *    Mirror goes, `lost` when the last side that draws on it stops, a `left: 0` mark when the last
 *    Rescue goes.
 * 3. Else (every copy played and no effect stands) `off` returns null: the card has nothing left to remove.
 *
 * Not exact, by data: a played card and a played Mirror (or MirrorB, or Rescue) of one side both
 * claim one standing effect, because the position does not record which card set it. Under
 * `markTurns` 2 a live own mark from an earlier turn can make a free ply look like a mark's.
 */
import { matrixCards } from './factors';
import type { Mark } from '../../src/rules/engine';
import type { CardName, Rules } from '../../src/rules/rules';
import type { Api, Color, Detector, Move, OffState, Ply, Position, SideContext } from './types';

type Full = Readonly<Rules>;

/** The rules a patch gives: `DEFAULT_RULES` under the patch (what `setRules(patch)` builds). */
export const fullRules = (api: Pick<Api, 'DEFAULT_RULES'>, patch: Partial<Rules>): Full => ({ ...api.DEFAULT_RULES, ...patch }) as Full;

/** The cards side `c` holds in `pos` under `r`: the dealt hand, then the drawn pile cards (the engine's `cardAt` order). */
export const heldOf = (r: Full, pos: Position, c: number): CardName[] => [...r.hands[c], ...r.piles[c].slice(0, pos.drawn?.[c] ?? 0)];

const bit = (pos: Position, c: number, k: number): boolean => ((pos.used?.[c] ?? 0) >> k & 1) === 1;

/** Side `c` holds a played copy of `card` (its bit is set). */
export const playedCopy = (r: Full, pos: Position, c: number, card: CardName): boolean =>
  r.hands[c].length > 0 && heldOf(r, pos, c).some((x, k) => x === card && bit(pos, c, k));

/** Side `c` holds an unplayed copy of `card` (dealt or drawn). A copy in the undrawn pile is not in the hand (SPEC 13 note 4). */
export const unplayedCopy = (r: Full, pos: Position, c: number, card: CardName): boolean =>
  r.hands[c].length > 0 && heldOf(r, pos, c).some((x, k) => x === card && !bit(pos, c, k));

/** The engine's own count: an unplayed copy of `card` among the `heldCount` cards of side `c` (live rules). */
export function holdsUnplayed(api: Api, pos: Position, c: Color, card: CardName): boolean {
  if (!api.handOf(c).length) return false;
  const used = pos.used?.[c] ?? 0;
  for (let k = 0, n = api.heldCount(c, pos.drawn?.[c] ?? 0); k < n; k++) if (api.cardAt(c, k) === card && !(used >> k & 1)) return true;
  return false;
}

/** The kind of a mark: Freeze (no ward), IceWall (ward), Firewall (ward and all). */
export const markCard = (k: Mark): CardName => (k.all ? 'Firewall' : k.ward ? 'IceWall' : 'Freeze');
/** The card of a follow-up by its `rage` value. */
export const holdCard = (rage: number | undefined): CardName => (rage === 1 ? 'Rage' : rage === 2 ? 'RageB' : rage === 3 ? 'Rally' : 'Haste');

/** The standing effects in `pos`, each with the side that owns it and the base card that sets it. */
export interface StandingEffect { kind: 'mark' | 'hold' | 'free' | 'draw'; side: Color; card: CardName }

export function standingEffects(r: Full, pos: Position): StandingEffect[] {
  const out: StandingEffect[] = [];
  for (const s of [0, 1] as Color[]) {
    const k = pos.marks?.[s];
    if (k && r.hands[s].length) out.push({ kind: 'mark', side: s, card: markCard(k) });
    if ((pos.drawn?.[s] ?? 0) > 0) out.push({ kind: 'draw', side: s, card: 'Growth' });
  }
  if (pos.haste !== undefined) out.push({ kind: 'hold', side: pos.turn, card: holdCard(pos.rage) });
  if (pos.free) {
    const own = pos.marks?.[pos.turn];
    out.push({ kind: 'free', side: pos.turn, card: own && own.left !== 0 ? markCard(own) : 'GrowthB' });
  }
  return out;
}

/** Does `card` claim effect `e`: a played copy on the owning side of the base card, of Rescue for a mark, or of a Mirror. */
function claims(r: Full, pos: Position, card: CardName, e: StandingEffect): boolean {
  if (!playedCopy(r, pos, e.side, card)) return false;
  if (card === 'Mirror' || card === 'MirrorB') return true;
  if (e.kind === 'draw') return card === 'Growth' || card === 'GrowthB';
  if (card === 'Rescue') return e.kind === 'mark' || (e.kind === 'free' && e.card !== 'GrowthB');
  return card === e.card;
}

/** Clear the standing effects that `card` claims; null when it claims none. */
export function clearStanding(r: Full, pos: Position, card: CardName): Position | null {
  const mine = standingEffects(r, pos).filter(e => claims(r, pos, card, e));
  if (!mine.length) return null;
  const next: Position = { ...pos };
  const marks: [Mark | undefined, Mark | undefined] = [pos.marks?.[0], pos.marks?.[1]];
  const drawn: [number, number] = [pos.drawn?.[0] ?? 0, pos.drawn?.[1] ?? 0];
  const used: [number, number] = [pos.used?.[0] ?? 0, pos.used?.[1] ?? 0];
  for (const e of mine) {
    if (e.kind === 'mark') {
      marks[e.side] = undefined;
      if (pos.free && pos.turn === e.side) delete next.free;
    } else if (e.kind === 'hold') { delete next.haste; delete next.rage; }
    else if (e.kind === 'free') delete next.free;
    else { drawn[e.side] = 0; used[e.side] &= (1 << r.hands[e.side].length) - 1; }
  }
  if (marks[0] || marks[1]) next.marks = marks; else delete next.marks;
  if (pos.drawn) next.drawn = drawn;
  if (used[0] || used[1]) next.used = used; else delete next.used;
  return next;
}

/** Does side `c` draw on the reserve under `r` (the engine's `drawsOnLost`, read from a patch, not the live rules)? */
export function drawsOnLostOf(r: Full, c: number): boolean {
  const inDeck = (s: number, x: CardName) => r.hands[s].includes(x) || r.piles[s].includes(x);
  const anyDeck = (x: CardName) => inDeck(0, x) || inDeck(1, x);
  return r.kings[c]?.power === 'Sacrifice' || inDeck(c, 'Sacrifice') || inDeck(c, 'Salvation')
    || (inDeck(c, 'Mirror') && (anyDeck('Sacrifice') || anyDeck('Salvation')));
}

/**
 * Remove every held copy of `card` from both sides: the dealt hand and the pile slots below `upTo`
 * (default: the drawn count of `pos`, so every held copy). New hands, piles, played bits and `drawn`,
 * then the dependent fields. A pile copy at or above `upTo` stays; a drawn one there stays drawn.
 * `upTo` lets the off switch apply the removal it chose at `before` to the result of the ply: a copy
 * that the ply itself draws was not in the hand at `before` (SPEC 12 note 1, 13 note 4).
 */
export function removeCard(api: Pick<Api, 'DEFAULT_RULES'>, patch: Partial<Rules>, pos: Position, card: CardName, upTo?: readonly [number, number]): { rules: Partial<Rules>; pos: Position } {
  const r = fullRules(api, patch);
  const hands: [CardName[], CardName[]] = [[], []], piles: [CardName[], CardName[]] = [[], []];
  const used: [number, number] = [0, 0], drawn: [number, number] = [0, 0];
  for (const c of [0, 1]) {
    hands[c] = r.hands[c].filter(x => x !== card);
    const d = pos.drawn?.[c] ?? 0, lim = Math.min(upTo?.[c] ?? d, d);
    const kept = r.piles[c].slice(0, lim).filter(x => x !== card);
    piles[c] = [...kept, ...r.piles[c].slice(lim)];
    drawn[c] = kept.length + d - lim;
    // A side with no hand spends a king power: its `used` entry counts uses, not card bits, and stays.
    if (!r.hands[c].length) { used[c] = pos.used?.[c] ?? 0; continue; }
    const n = r.hands[c].length;
    let j = 0;
    heldOf(r, pos, c).forEach((x, k) => { if (x === card && (k < n || k - n < lim)) return; if (bit(pos, c, k)) used[c] |= 1 << j; j++; });
  }
  const rules: Partial<Rules> = { ...patch, hands, piles };
  const nr = fullRules(api, rules);
  const next: Position = { ...pos };
  if (used[0] || used[1]) next.used = used; else delete next.used;
  if (pos.drawn) next.drawn = drawn;
  // A dependent field goes only when this removal ends its last reader (SPEC 12 note 2).
  const deckOf = (q: Full) => (x: CardName) => [0, 1].some(c => q.hands[c].includes(x) || q.piles[c].includes(x));
  const anyDeck = deckOf(nr), anyDeckBefore = deckOf(r);
  if (anyDeckBefore('Mirror') && !anyDeck('Mirror')) delete next.last;
  const drawsBefore = drawsOnLostOf(r, 0) || drawsOnLostOf(r, 1);
  if (drawsBefore && !drawsOnLostOf(nr, 0) && !drawsOnLostOf(nr, 1)) delete next.lost;
  const lapsingBefore = r.markTurns === 1 && anyDeckBefore('Rescue');
  if (pos.marks && lapsingBefore && !(nr.markTurns === 1 && anyDeck('Rescue'))) {
    const marks = pos.marks.map(k => (k?.left === 0 ? undefined : k)) as [Mark | undefined, Mark | undefined];
    if (marks[0] || marks[1]) next.marks = marks; else delete next.marks;
  }
  return { rules, pos: next };
}

/** The card a move plays: the Mirror card for a move via one, else the card of its tag; '' for no power. */
export const playedCard = (api: Pick<Api, 'TAG_POWER'>, m: Move): CardName | '' =>
  m.via === 'mirror' ? 'Mirror' : m.via === 'mirrorb' ? 'MirrorB' : m.power ? api.TAG_POWER[m.power] : '';

function directOf(card: CardName) {
  return (api: Api, p: Ply, _ctx: SideContext): boolean => {
    const m = p.move, c = p.before.turn;
    if (!m.power || !api.handOf(c).length) return false;
    if (card === 'Mirror' || card === 'MirrorB') {
      const via = card === 'Mirror' ? 'mirror' : 'mirrorb';
      if (m.via !== via || !holdsUnplayed(api, p.before, c, card)) return false;
      const copied = api.TAG_POWER[m.power];
      // Mirror copies the card the opponent played last; MirrorB another unplayed card of the own hand.
      return card === 'Mirror' ? p.before.last?.[c ^ 1] === copied : holdsUnplayed(api, p.before, c, copied);
    }
    return m.via === undefined && api.TAG_POWER[m.power] === card && holdsUnplayed(api, p.before, c, card);
  };
}

function offOf(card: CardName) {
  return (api: Api, rules: Partial<Rules>, pos: Position): OffState | null => {
    const r = fullRules(api, rules);
    const cleared = clearStanding(r, pos, card);
    // `same`: the branch chosen here, applied to the result of the ply (SPEC 12 note 1).
    if (cleared) return { rules, pos: cleared, same: p => clearStanding(r, p, card) ?? p };
    if (![0, 1].some(c => unplayedCopy(r, pos, c, card))) return null;
    // `same` removes the copies held at `before`: a copy that the ply draws stays (SPEC 13 note 4).
    const upTo: [number, number] = [pos.drawn?.[0] ?? 0, pos.drawn?.[1] ?? 0];
    return { ...removeCard(api, rules, pos, card), same: p => removeCard(api, rules, p, card, upTo).pos };
  };
}

/** One detector per card of the bundle's `CARDS_LIST`, in registry order. */
export function cardDetectors(api: Pick<Api, 'CARDS_LIST'>): Detector[] {
  return matrixCards(api).map(d => ({ item: { factor: 'card', id: d.id }, direct: directOf(d.id), off: offOf(d.id) }));
}

/** Which `off` applies when, per card (documentation data for the report). */
export const CARD_OFF: Readonly<Record<string, string>> = Object.freeze({
  Freeze: 'standing: the frozen mark of a side with a played Freeze (and its free flag on the marker\'s free ply); else the hand',
  IceWall: 'standing: the warded mark of a side with a played IceWall (and its free flag); else the hand',
  Firewall: 'standing: the all mark of a side with a played Firewall (and its free flag); else the hand',
  Haste: 'standing: the follow-up with rage absent of the side to move with a played Haste; else the hand',
  Rage: 'standing: the follow-up with rage 1; else the hand',
  RageB: 'standing: the follow-up with rage 2; else the hand',
  Rally: 'standing: the follow-up with rage 3; else the hand',
  Rescue: 'standing: the own mark of a side with a played Rescue (and its free flag); else the hand, which also drops a left-0 mark',
  Growth: 'standing: the drawn cards of a side with a played Growth; else the hand',
  GrowthB: 'standing: the drawn cards and the free ply of a side with a played GrowthB; else the hand',
  Mirror: 'standing: every standing effect of a side with a played Mirror; else the hand, which also drops last',
  MirrorB: 'standing: every standing effect of a side with a played MirrorB; else the hand',
  Sacrifice: 'the hand; lost goes when no side draws on the reserve any more',
  Salvation: 'the hand; lost goes when no side draws on the reserve any more',
  other: 'the hand: every held copy (dealt or drawn) out of both sides; an undrawn pile copy stays; null once every held copy is played',
});
