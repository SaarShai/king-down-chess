/** The Spoils Draft: three legal choices after a won battle, and how a choice changes the warband. */
import { LETTERS, type CardName, type KingChoice } from '../rules/engine';
import { SHIPPED_VALUES } from '../ai/piece-values';
import { ALWAYS_ON, DEAL_CARDS, cardLabel, kingName, powerLabel, sameKing } from './cards';
import { ARMY_PIECES, HAND_CAP, armyFault, pieceName, runRng, vaultLive, warbandFault } from './encounters';
import { pickIndex } from './rng';
import type { DraftOption, GauntletRunState } from './types';

/** The warband that a draft changes. */
export interface Warband { back: string; king: KingChoice; hand: readonly CardName[] }

/** The value of a piece letter in centipawns (`SHIPPED_VALUES`). */
export const pieceValue = (letter: string): number => SHIPPED_VALUES[LETTERS.indexOf(letter)] ?? 0;

/** A piece spoil must add at least this much value: no side step such as a knight to a maester. */
export const MIN_UPGRADE = 10;

const FILES = 'abcdefgh';

/** A new back rank for the same king and hand: a legal army, and Hop stays playable. */
const fits = (w: Warband, back: string): boolean => armyFault(back) === null && (!w.hand.includes('Vault') || vaultLive(back));

/** Every legal card spoil: a new card, or at a full hand a swap of one card for a new one. */
export function cardOptions(w: Warband): DraftOption[] {
  const fresh = DEAL_CARDS.filter(c => !w.hand.includes(c) && (c !== 'Vault' || vaultLive(w.back)));
  if (w.hand.length < HAND_CAP) {
    return fresh.map(card => ({ id: `card:${card}`, kind: 'card', title: cardLabel(card), subtitle: `Add the ${cardLabel(card)} card to your hand.`, card }));
  }
  return w.hand.flatMap((old, replaceIndex) => fresh.map(card => ({
    id: `swap:${replaceIndex}:${card}`, kind: 'card' as const, title: cardLabel(card),
    subtitle: `Put ${cardLabel(card)} in your hand in place of ${cardLabel(old)}.`, card, replaceIndex,
  })));
}

/** Every legal piece spoil: one piece (not the king) becomes a piece of more value; never a second queen. */
export function pieceOptions(w: Warband): DraftOption[] {
  const out: DraftOption[] = [];
  for (let f = 0; f < 8; f++) {
    const oldPiece = w.back[f];
    if (oldPiece === 'K') continue;
    for (const newPiece of ARMY_PIECES) {
      if (pieceValue(newPiece) < pieceValue(oldPiece) + MIN_UPGRADE) continue;
      if (newPiece === 'Q' && w.back.includes('Q')) continue;
      const newBack = w.back.slice(0, f) + newPiece + w.back.slice(f + 1);
      if (!fits(w, newBack)) continue;
      out.push({
        id: `piece:${f}:${newPiece}`, kind: 'piece', title: pieceName(newPiece),
        subtitle: `Your ${pieceName(oldPiece)} on ${FILES[f]}1 becomes ${/^[AEIOU]/.test(pieceName(newPiece)) ? 'an' : 'a'} ${pieceName(newPiece)}.`,
        replaceIndex: f, oldPiece, newPiece, newBack,
      });
    }
  }
  return out;
}

/** Every king spoil: one of the other always-on kings. */
export function kingOptions(w: Warband): DraftOption[] {
  return ALWAYS_ON.filter(k => !sameKing(k, w.king)).map(k => ({
    id: `king:${k.king}:${k.power}`, kind: 'king', title: `${kingName(k.king)} King`,
    subtitle: `Your king becomes the ${kingName(k.king)} King, with ${powerLabel(k.power)}.`,
    king: { ...k },
  }));
}

/** Every arrange spoil: two pieces of different kinds (not the king) change squares. */
export function arrangeOptions(w: Warband): DraftOption[] {
  const out: DraftOption[] = [];
  for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) {
    const pa = w.back[a], pb = w.back[b];
    if (pa === 'K' || pb === 'K' || pa === pb) continue;
    const row = [...w.back];
    [row[a], row[b]] = [row[b], row[a]];
    const newBack = row.join('');
    if (!fits(w, newBack)) continue;
    out.push({
      id: `arrange:${a}:${b}`, kind: 'arrange', title: 'New order',
      subtitle: `Your ${pieceName(pa)} on ${FILES[a]}1 and your ${pieceName(pb)} on ${FILES[b]}1 change squares.`,
      newBack,
    });
  }
  return out;
}

/**
 * Three different legal spoils, the same for the same run and battle: a card (or a card swap at a
 * full hand), a piece upgrade, and a new king or a new order. When a kind has no legal choice, a
 * choice of another kind takes its place.
 */
export function generateDraft(w: Warband, rng: () => number): DraftOption[] {
  const pools = { card: cardOptions(w), piece: pieceOptions(w), king: kingOptions(w), arrange: arrangeOptions(w) };
  const third = rng() < 0.5 ? 'king' : 'arrange';
  const order: (keyof typeof pools)[] = ['card', 'piece', third, third === 'king' ? 'arrange' : 'king', 'card', 'piece'];
  const out: DraftOption[] = [];
  for (const kind of order) {
    if (out.length === 3) break;
    const left = pools[kind].filter(o => !out.some(x => x.id === o.id));
    if (left.length) out.push(left[pickIndex(rng, left.length)]);
  }
  return out;
}

/** The draft after battle `state.battleIndex` of a run. */
export const draftFor = (state: GauntletRunState): DraftOption[] =>
  generateDraft({ back: state.playerBack, king: state.playerKing, hand: state.playerHand }, runRng(state.mode, state.seed, 'draft', state.battleIndex));

/** The warband after a spoil. Throws when the spoil does not fit the warband or breaks a rule. */
export function applyOption(w: Warband, o: DraftOption): Warband {
  let next: Warband;
  if (o.kind === 'card') {
    if (!o.card) throw new Error(`draft ${o.id}: no card`);
    const hand = [...w.hand];
    if (o.replaceIndex === undefined) hand.push(o.card);
    else if (o.replaceIndex >= 0 && o.replaceIndex < hand.length) hand[o.replaceIndex] = o.card;
    else throw new Error(`draft ${o.id}: no hand slot ${o.replaceIndex}`);
    next = { ...w, hand };
  } else if (o.kind === 'piece') {
    const f = o.replaceIndex ?? -1;
    if (f < 0 || f > 7 || w.back[f] !== o.oldPiece || !o.newPiece || o.newPiece.length !== 1) throw new Error(`draft ${o.id}: the piece does not fit`);
    if (pieceValue(o.newPiece) < pieceValue(o.oldPiece) + MIN_UPGRADE) throw new Error(`draft ${o.id}: not an upgrade`);
    next = { ...w, back: w.back.slice(0, f) + o.newPiece + w.back.slice(f + 1) };
  } else if (o.kind === 'king') {
    if (!o.king) throw new Error(`draft ${o.id}: no king`);
    next = { ...w, king: { ...o.king } };
  } else {
    if (!o.newBack || [...o.newBack].sort().join('') !== [...w.back].sort().join('')) throw new Error(`draft ${o.id}: not the same pieces`);
    next = { ...w, back: o.newBack };
  }
  const fault = warbandFault(next.back, next.king, next.hand);
  if (fault) throw new Error(`draft ${o.id}: ${fault}`);
  return next;
}

/**
 * The first rule that spoil `o` breaks for warband `before`, or null. The rules: the spoil applies,
 * the warband stays legal (`warbandFault`: one guard next to the king, one beast, bishops on two
 * colours, no card twice, at most 4 cards, no dead Hop), no queen goes away, a piece spoil adds
 * value, and a card spoil is a card not in the hand. For a check of a saved draft.
 */
export function spoilFault(before: Warband, o: DraftOption): string | null {
  let after: Warband;
  try { after = applyOption(before, o); } catch (e) { return (e as Error).message; }
  const queens = (s: string): number => s.split('Q').length - 1;
  if (queens(after.back) < queens(before.back)) return `draft ${o.id}: a queen goes away`;
  if (o.kind === 'card' && before.hand.includes(o.card!)) return `draft ${o.id}: the card is in the hand`;
  return null;
}
