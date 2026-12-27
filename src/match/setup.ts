import { DEAL_CARDS, DEFAULT_DEAL } from '../content/cards';
/**
 * The plugin game setup (spec "Modules: Game setup"): the initiator's options, the draw, the seat choices and
 * the built match setup. Pure and zod-free, so the app page may import it; the schema is in `setup-schema.ts`.
 * It lives outside `src/rules/`, so it leaves the engine hash (saved matches) alone.
 * The draw owns the default setup rules, matching the bishops and guard checks in `validateChoice`.
 */
import { fromFen, POOL, shuffle } from '../rules/setup';
import { kingLabel, type CardName, type KingChoice, type PowerName } from '../rules/rules';
import { CANON, gameConfig } from '../rules/game-config';
import { dealAgain, wonAtOnce } from './first-turn';
import type { MatchSetup } from './index';

export { DEAL_CARDS, DEFAULT_DEAL };
/** The deals, the kings and the army draw of a match come from one source (src/rules/game-config.ts). */
const MATCH = gameConfig('match');
/** The last four cards of a choice stay on: a hand needs four. */
export const cardLocked = (picked: readonly CardName[], card: CardName) => picked.length <= 4 && picked.includes(card);
export const selectCard = (picked: readonly CardName[], card: CardName, on: boolean): readonly CardName[] =>
  !on && cardLocked(picked, card) ? picked : DEAL_CARDS.filter(c => c === card ? on : picked.includes(c));
/** The piece kinds of the "all" sheet: each kind of `POOL` once (spec Q7); `single` can reduce a two-copy kind to one. */
export const POOL_KINDS: readonly string[] = [...new Set(POOL)];
export const DOUBLE_KINDS = POOL_KINDS.filter(kind => POOL.split(kind).length === 3);

export interface Options { fairy: boolean; pool: readonly string[]; single?: string[]; arrangement: boolean; classic: boolean; cards: boolean; cardPool: readonly CardName[]; kingPowers: boolean }
/** The five feature switches that a random game must share with a Find (owner, D1 a). The piece and card pools may differ. */
export const switches = ({ fairy, arrangement, classic, cards, kingPowers }: Options) => JSON.stringify({ fairy, arrangement, classic, cards, kingPowers });
/** Frozen to the arrays: a caller copies them (`[...o.pool]`) before an edit. */
export const DEFAULT_OPTIONS: Readonly<Options> = Object.freeze({ fairy: true, pool: Object.freeze([...POOL_KINDS]), arrangement: true, classic: false, cards: false, cardPool: DEFAULT_DEAL, kingPowers: false });

/** The first ranked family is fixed before the army and cards are drawn. */
export const RANKED_OPTIONS: Readonly<Options> = Object.freeze({ ...DEFAULT_OPTIONS, arrangement: false, cards: true, kingPowers: true });

export const countedPool = ({ pool, single }: Pick<Options, 'pool' | 'single'>): string => [...POOL].filter((l, i) => pool.includes(l) && (!single?.includes(l) || POOL.indexOf(l) === i)).join('');

/** Why `o` is not a legal set of options, or null (spec Q7, Q19, Q20). */
export function validate(o: Options): string | null {
  if (o.classic && o.fairy) return 'Classic needs Fairy pieces off.';
  if (o.arrangement && !o.fairy) return 'A manual lineup needs Fairy pieces on.';
  if (o.single?.length) {
    if (!o.fairy) return 'Single pieces need Fairy pieces on.';
    if (new Set(o.single).size !== o.single.length || o.single.some(k => !o.pool.includes(k) || !DOUBLE_KINDS.includes(k))) return 'Unknown, repeated or unavailable single piece kind.';
  }
  if (o.fairy) {
    if (new Set(o.pool).size !== o.pool.length || o.pool.some(k => !POOL_KINDS.includes(k))) return 'Unknown or repeated piece kind.';
    if (countedPool(o).length < 7) return 'Keep at least 7 pieces in the pool.';
  }
  if (new Set(o.cardPool).size !== o.cardPool.length || o.cardPool.some(c => !DEAL_CARDS.includes(c))) return 'Unknown or repeated card.';
  if (o.cards && o.cardPool.length < 4) return 'Keep at least 4 cards.';
  return null;
}

/** The draw: the army both sides field (8 letters, the king included) and the hand both sides hold. */
export interface Draw { army: string; hand: CardName[] }

/**
 * Draws the army through `randomBackRank` (or the chess start with Classic) and deals 4 cards, the same for both sides.
 * `kept` is the army that a rematch keeps. A deal that White wins on his first turn is dealt again (first-turn.ts): a new
 * army, or new cards when the army stays. The seats choose their kings and their order later, so neither is in this check.
 */
export function draw(o: Options, rng: () => number, kept?: string | null): Draw {
  const error = validate(o); if (error) throw new Error(error);
  const army = () => kept ?? (o.classic ? CANON.classicArmy : MATCH.drawArmy(rng, o.fairy ? countedPool(o) : CANON.chessPool));
  const hand = () => o.cards ? MATCH.dealHand(o.cardPool, { powers: o.kingPowers }, rng) : [];
  return dealAgain(() => ({ army: army(), hand: hand() }), d => !!d.hand.length && wonAtOnce(d.army, MATCH.baseRules(undefined, d.hand, undefined, { classic: o.classic, defaults: true })));
}

/** The choices each seat makes before the game: a king and power, and its own order of the army. */
export const seatChoicesNeeded = (o: Options): { king: boolean; order: boolean } => ({ king: o.kingPowers, order: o.arrangement });

/** One seat's choice: its king and power (null with powers off) and its order of the army. */
export interface Choice { king: KingChoice | null; order: string }
/** The powers with no uses under `POWERS_BALANCED`: the only ones a hand allows (`setRules`; spec Q19). A test holds it to the engine. */
export const ALWAYS_ON: readonly PowerName[] = CANON.alwaysOn;

/** The finite admission rules fixed when an account game draws. No hidden seat choice is stored here. */
export interface SetupAdmission { kings: readonly KingChoice[]; arrangement: boolean; bishopsOpposite: boolean; guardAdjacent: boolean }
export function setupAdmission(o: Options): SetupAdmission {
  return { kings: o.kingPowers ? MATCH.kingChoices(MATCH.modeOf(true, o.cards)) : [], arrangement: o.arrangement, bishopsOpposite: true, guardAdjacent: true };
}

/** Why `row` is not a legal order of `army`: the same letters, bishops on opposite colours, the guard next to the king (spec Q8). */
function arrangementError(row: string, army: string, admission: SetupAdmission): string | null {
  if ([...row].sort().join('') !== [...army].sort().join('')) return 'Use the same pieces as the lineup.';
  const bishops = [...row].flatMap((p, i) => (p === 'B' ? [i] : []));
  if (admission.bishopsOpposite && bishops.length === 2 && (bishops[0] + bishops[1]) % 2 === 0) return 'Bishops must stand on opposite colours.';
  if (admission.guardAdjacent && row.includes('G') && Math.abs(row.indexOf('G') - row.indexOf('K')) !== 1) return 'The guard must stand next to the king.';
  return null;
}

/** Why a seat's choice is not legal for these options and this draw, or null. */
export function validateChoice(o: Options, d: Draw, c: Choice, admission = setupAdmission(o)): string | null {
  const orderError = admission.arrangement ? arrangementError(c.order, d.army, admission) : c.order === d.army ? null : 'Use the drawn order.';
  if (orderError) return orderError;
  if (!admission.kings.length) return c.king ? 'King powers are off.' : null;
  if (!c.king || !admission.kings.some(k => k.king === c.king!.king && k.power === c.king!.power)) return o.cards ? 'With cards, pick a power that is always on.' : 'Pick a king and one of its two powers.';
  return null;
}

/** The seat's choice when it makes none: Spirit/Mercy for White, Shadow/Darkness for Black; a computer arranges at random. */
export function defaultChoice(o: Options, d: Draw, seat: 0 | 1, rng: () => number, computer: boolean, admission = setupAdmission(o)): Choice {
  const king: KingChoice | null = !o.kingPowers ? null : MATCH.seatKing(seat);
  let order = d.army;
  if (admission.arrangement && computer) do order = shuffle([...d.army], rng).join(''); while (arrangementError(order, d.army, admission));
  return { king, order };
}

/** The match setup from the options, the draw and both seats' choices. */
export function buildSetup(o: Options, d: Draw, seats: readonly [Choice, Choice], admission = setupAdmission(o)): MatchSetup {
  for (const c of seats) { const error = validateChoice(o, d, c, admission); if (error) throw new Error(error); }
  const [w, b] = seats, kings = `${kingLabel(w.king)},${kingLabel(b.king)}`;
  const match: MatchSetup = w.order === b.order ? { backRank: w.order, kings } : { fen: `${b.order.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${w.order} w - - 0 1`, kings };
  return { ...match, ...(o.classic ? { classic: true } : {}), ...(d.hand.length ? { hand: [...d.hand] } : {}) };
}

/**
 * The start of a match once both seats have chosen. Two orders that are fine alone can together let White win on his first
 * turn, so the check runs again on the real start. Both seats keep their order and get new cards. A choice of exactly four
 * cards always deals the same hand: then Black's order is drawn again.
 */
export function startSetup(o: Options, d: Draw, seats: readonly [Choice, Choice], admission = setupAdmission(o), rng: () => number = Math.random): MatchSetup {
  const [white, black] = seats, first = buildSetup(o, d, seats, admission);
  const won = ({ backRank, fen, hand }: MatchSetup) =>
    wonAtOnce(backRank ?? fromFen(fen!), MATCH.baseRules([white.king, black.king], [...hand!], undefined, { classic: o.classic, defaults: true }));
  if (!d.hand.length || !won(first)) return first;
  const fixed = o.cardPool.length === CANON.handSize;
  return dealAgain(() => fixed
    ? buildSetup(o, d, [white, { ...black, order: defaultChoice({ ...o, arrangement: true }, d, 1, rng, true, { ...admission, arrangement: true }).order }], { ...admission, arrangement: true })
    : buildSetup(o, { ...d, hand: MATCH.dealHand(o.cardPool, { powers: o.kingPowers }, rng) }, seats, admission), won);
}
