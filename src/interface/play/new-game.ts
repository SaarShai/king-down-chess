/**
 * The next game (launch decision 26): one candidate outside the live game. It holds the army, the kings, the hands and
 * the side that the next game uses, so the army on the screen is the army of the new game. No DOM and no storage.
 */
import { matchPromotions } from '../../rules/readings';
import { Game } from '../../game';
import { A, G, K, L, M, O, P, S, colorOf, typeOf, type Color, type PieceType, type Rules } from '../../rules/engine';
import { FAIR_BAND_CARDS } from '../../content/cards';
import { DEAL_CARDS, DOUBLE_KINDS, POOL_KINDS } from '../../match/setup';
import { swordAsked } from '../../render/lands/bar-asked';
import { dealAgain, handKey, wonAtOnce } from '../../match/first-turn';
import type { CardName, KingChoice } from '../../rules/rules';
import { toFen } from '../../rules/setup';
import { FIRST_DEAL } from '../../first-deal';
import { readLineup, type BotLineup } from './lineups';
import { PLAY_CONFIG, hasCards, hasPowers, rulesOf, type BoardStyle, type GameType, type Level } from './saved';
import { resolveSide, type SideChoice } from './sides';
import { isSpeedPreset, isWholePreset, SPEED_TIMES, type SpeedPreset, type WholePreset } from './solo-clock';

/** Power-user New Game customizers stay dev-gated behind ?custom=1 for MVP focus. */
export const customSetupEnabled = (search = globalThis.location?.search ?? ''): boolean =>
  new URLSearchParams(search).get('custom') === '1';

/** The Solo Gauntlet entry on Home stays dev-gated behind ?gauntlet=1 while Milestone 1 ships without it. */
export const gauntletEnabled = (search = globalThis.location?.search ?? ''): boolean =>
  new URLSearchParams(search).get('gauntlet') === '1';

/** The What If coach stays dev-gated behind ?whatif=1 while Milestone 1 ships without it. */
export const whatIfEnabled = (search = globalThis.location?.search ?? ''): boolean =>
  new URLSearchParams(search).get('whatif') === '1';

/** An explicit board takes priority over the older ?figures=pixel preview link. */
export const boardOverride = (search = globalThis.location?.search ?? ''): BoardStyle | null => {
  const query = new URLSearchParams(search);
  const value = query.get('board') ?? (query.get('figures') === 'pixel' ? 'pixel' : null);
  return value === 'paper' || value === 'pixel' ? value : value === 'painted' || value === 'classic' ? 'classic' : null;
};
/** True when the browser has the WebGL2 API (the papercraft board needs it). A failed context still falls back to the painted board. */
export const hasWebGL2 = (): boolean => typeof globalThis.WebGL2RenderingContext === 'function';
/**
 * The board style that the page shows: the ?board= override, else the stored style. Pixel is the default and needs no
 * WebGL2. Without WebGL2 the painted board draws in place of the papercraft board. next.html applies the same rule before
 * the first paint.
 */
export const shownBoardStyle = (search = globalThis.location?.search ?? '', style: BoardStyle = 'pixel', webgl2 = true): BoardStyle =>
  boardOverride(search) ?? (style === 'paper' && !webgl2 ? 'classic' : style);

/** The stored options of the next game (main.ts). */
export const OPTIONS_KEY = 'kingdown.game-options';
/** The piece letters that the selected first and second copies give. */
export { DOUBLE_KINDS };
export const poolLetters = (kinds: readonly string[], seconds: readonly string[] = DOUBLE_KINDS) => kinds.map(kind => kind + (seconds.includes(kind) ? kind : '')).join('');
/** The kings and powers that a game of this type can deal: with cards, only the always-on powers (APP/src/match/setup.ts:58). */
export const kingChoices = (setup: GameType): KingChoice[] => PLAY_CONFIG.kingChoices(setup);
/** A random king for the Bot: each king that the game type allows has the same chance, then each of its legal powers. With cards, only Mud, Spirit and Shadow can play. */
export function randomKing(setup: GameType, random: () => number = Math.random): KingChoice {
  const legal = kingChoices(hasCards(setup) ? 'both' : 'powers'), kings = [...new Set(legal.map(c => c.king))];
  const king = kings[Math.floor(random() * kings.length)], powers = legal.filter(c => c.king === king);
  return powers[Math.floor(random() * powers.length)];
}
/** The options of the next game beyond its type: the piece kinds, the arrangement, the cards and your king (owner playtest section 2). */
export interface GameOptions {
  /** The piece kinds that the deal can use: 7 letters or more of the pool. */
  pool: readonly string[];
  /** The selected second copies. A missing field reads the full counts from builds 4 to 6. */
  seconds?: readonly string[];
  arrangement: 'random' | 'manual';
  /** Solo only. Omit for a fresh draw. A saved match keeps its own starting position. */
  lineup?: BotLineup;
  /** At least four released cards. */
  cardPool: readonly CardName[];
  /** Your preferred king and power; null uses Spirit with Mercy. Cards use a legal power until cards go off. */
  king: KingChoice | null;
  /** The computer's preferred king and power. No choice leaves the deal random. */
  opponentKing?: KingChoice;
  /** Speed Play: the solo clock of the next game. A missing field is Off (no clock). */
  speed?: SpeedPreset;
  /** The time of the whole match beside a quick turn, from "Your clock" of the new Home. */
  whole?: WholePreset;
}
export { FAIR_BAND_CARDS };
export const DEFAULT_OPTIONS: Readonly<GameOptions> = Object.freeze({ pool: POOL_KINDS, seconds: DOUBLE_KINDS, arrangement: 'random', cardPool: FAIR_BAND_CARDS, king: PLAY_CONFIG.seatKing(0) });
/** Only with the trial of the sword: without it a lineup that was chosen there has no effect. */
export const canChooseLineup = ({ pool, seconds, arrangement }: GameOptions) =>
  swordAsked() && arrangement === 'random' && poolLetters(pool, seconds) === poolLetters(POOL_KINDS);

function botOptions(options: GameOptions, value: unknown = options.lineup): GameOptions {
  if (value === undefined && !options.lineup) return options;
  const { lineup: _old, ...plain } = options;
  const checked = canChooseLineup(plain) && readLineup(value);
  return checked ? { ...plain, lineup: checked } : plain;
}

/** Keep the preferred power; cards use a legal power until cards go off again. */
export function shownKing(setup: GameType, preferred: KingChoice | null): KingChoice {
  const choices = kingChoices(hasCards(setup) ? 'both' : 'powers');
  return choices.find(c => c.king === preferred?.king && c.power === preferred.power)
    ?? choices.find(c => c.king === preferred?.king) ?? PLAY_CONFIG.seatKing(0);
}
/** The first copy owns the second: add 2nd adds x1; remove x1 removes 2nd. */
export function selectPiece(options: GameOptions, kind: string, copy: 1 | 2, on: boolean): GameOptions {
  let pool = [...options.pool], seconds = [...(options.seconds ?? DOUBLE_KINDS.filter(k => pool.includes(k)))];
  if (on) { if (!pool.includes(kind)) pool.push(kind); if (copy === 2 && !seconds.includes(kind)) seconds.push(kind); }
  else if (copy === 1) { pool = pool.filter(k => k !== kind); seconds = seconds.filter(k => k !== kind); }
  else seconds = seconds.filter(k => k !== kind);
  return { ...options, pool: POOL_KINDS.filter(k => pool.includes(k)), seconds: DOUBLE_KINDS.filter(k => seconds.includes(k)) };
}
/** Seven pieces must remain to fill the back rank. */
export function poolLocked(pool: readonly string[], kind: string, seconds: readonly string[] = DOUBLE_KINDS, copy: 1 | 2 = 1): boolean {
  const next = selectPiece({ ...DEFAULT_OPTIONS, pool, seconds }, kind, copy, false);
  return (copy === 1 ? pool : seconds).includes(kind) && poolLetters(next.pool, next.seconds).length < 7;
}
/** Decision 124 item 3: the panel keeps its 2nd-copy choices; `onlineOptions` sends each two-copy kind without its 2nd copy as `single`. */
export const onlinePanelOptions = (options: GameOptions): GameOptions => ({ pool: [...options.pool], ...(options.seconds ? { seconds: [...options.seconds] } : {}), arrangement: options.arrangement, cardPool: [...options.cardPool], king: options.king });
/** The server's `single` list (decision 124 item 3): selected two-copy kinds without a 2nd copy. No `seconds` means both copies, as before. */
export const singleKinds = (options: Pick<GameOptions, 'pool' | 'seconds'>): string[] => options.seconds ? DOUBLE_KINDS.filter(kind => options.pool.includes(kind) && !options.seconds!.includes(kind)) : [];
export const LEVELS: readonly Level[] = ['casual', 'clever', 'club'];
/** Native slider keys, clamped at the two ends. */
export function levelKey(level: Level, key: string): Level {
  const at = LEVELS.indexOf(level);
  return LEVELS[key === 'Home' ? 0 : key === 'End' ? 2 : Math.max(0, Math.min(2, at + (['ArrowRight', 'ArrowUp'].includes(key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(key) ? -1 : 0)))];
}
export { cardLocked, selectCard } from '../../match/setup';
/** A sign-in return keeps the panel choices, including its card choice. */
export const PANEL_KEY = 'kingdown.new-game-return';
export interface PanelMemory {
  setup: GameType; level: Level; sideChoice: SideChoice; options: GameOptions;
  opponent: 'computer' | 'person'; section: 'pieces' | 'powers' | 'cards' | null;
  action?: 'link' | 'name' | 'friend' | null;
  deal?: Pick<NewGameDraft, 'back' | 'player' | 'rules'>;
}
export function readPanel(value: unknown): PanelMemory | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as PanelMemory & { cardMode?: 'all' | 'four'; picked?: CardName[] };
  const options = readOptions(v.options);
  if (v.cardMode === 'all') options.cardPool = DEAL_CARDS;
  else if (v.cardMode === 'four') options.cardPool = readOptions({ ...options, cardPool: v.picked }).cardPool;
  if (!['pieces', 'powers', 'cards', 'both'].includes(v.setup) || !LEVELS.includes(v.level) || !['light', 'dark', 'random'].includes(v.sideChoice)) return null;
  const deal = v.deal, kings = deal?.rules?.kings, hands = deal?.rules?.hands;
  const validDeal = deal && (!v.options?.lineup || options.lineup?.order === deal.back)
    && /^[A-Z]{8}$/.test(deal.back) && [...deal.back].filter(c => c === 'K').length === 1
    && [...deal.back].every(c => c === 'K' || POOL_KINDS.includes(c)) && (deal.player === 0 || deal.player === 1)
    && Array.isArray(kings) && kings.length === 2 && kings.every(k => hasPowers(v.setup) ? k && kingChoices(v.setup).some(c => c.king === k.king && c.power === k.power) : k === null)
    && Array.isArray(hands) && hands.length === 2 && hands.every(h => Array.isArray(h) && h.length === (hasCards(v.setup) ? 4 : 0) && new Set(h).size === h.length && h.every(c => DEAL_CARDS.includes(c))) && hands[0].join() === hands[1].join();
  // The panel must also apply its normal king choices when an old preview needs a new deal.
  const rules = validDeal && v.sideChoice !== 'random' ? { ...rulesOf(v.setup, kings, hands), ...matchPromotions({ backRank: deal.back }) } : null;
  const keep = deal && rules && (!hasCards(v.setup) || !wonAtOnce(deal.back, rules));
  return { setup: v.setup, level: v.level, sideChoice: v.sideChoice === 'dark' ? 'dark' : 'light', options, opponent: v.opponent === 'person' ? 'person' : 'computer',
    section: ['pieces', 'powers', 'cards'].includes(v.section ?? '') ? v.section : null,
    action: v.action === 'link' || v.action === 'name' || v.action === 'friend' ? v.action : undefined,
    ...(keep ? { deal: { back: deal.back, player: deal.player, rules } } : {}) };
}
/** Reopen the exact preview after sign-in; the card and king checks above admit only this game's content. */
export function restorePanel(memory: PanelMemory): NewGameDraft {
  const { deal, ...settings } = memory;
  if (!deal) return createDraft(settings);
  return { ...settings, ...deal, game: new Game(deal.back, deal.rules) };
}
/** Normalize power-user customizer options to MVP defaults unless ?custom=1 is enabled. */
export function mvpOptions(options: GameOptions, custom = customSetupEnabled()): GameOptions {
  options = botOptions(options);
  if (custom) return options;
  return {
    pool: DEFAULT_OPTIONS.pool,
    seconds: DEFAULT_OPTIONS.seconds,
    arrangement: DEFAULT_OPTIONS.arrangement,
    ...(options.lineup && { lineup: options.lineup }),
    cardPool: DEFAULT_OPTIONS.cardPool,
    king: options.king,
    // Home names the rival, so the last choice stays for him too.
    ...(options.opponentKing ? { opponentKing: options.opponentKing } : {}),
    ...(options.speed && options.speed !== 'off' ? { speed: options.speed, ...(options.whole && SPEED_TIMES[options.speed].eachTurn ? { whole: options.whole } : {}) } : {}),
  };
}
/** Normalize panel memory for default MVP so stale custom options or deals cannot lock hidden controls. */
export function mvpPanel(memory: PanelMemory | null | undefined, custom = customSetupEnabled()): PanelMemory | null {
  if (!memory || custom) return memory ?? null;
  const options = mvpOptions(memory.options, false);
  const changed =
    memory.options.arrangement !== options.arrangement ||
    poolLetters(memory.options.pool, memory.options.seconds) !== poolLetters(options.pool, options.seconds) ||
    memory.options.cardPool.join() !== options.cardPool.join() ||
    !!memory.deal?.rules?.hands?.some(hand => hand.some(card => !options.cardPool.includes(card)));
  const { deal, ...rest } = memory;
  return {
    ...rest,
    options,
    section: memory.section === 'pieces' ? null : memory.section,
    ...(!changed && deal ? { deal } : {}),
  };
}
/** The options of a stored value, each field checked; a wrong field takes its default. */
export function readOptions(value: unknown): GameOptions {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof GameOptions, unknown>>;
  const rawSeconds = v.seconds;
  const seconds = DOUBLE_KINDS.filter(kind => Array.isArray(v.pool) && v.pool.includes(kind) && (!Array.isArray(rawSeconds) || rawSeconds.includes(kind)));
  const validPool = Array.isArray(v.pool) && v.pool.every(kind => POOL_KINDS.includes(kind as string)) && new Set(v.pool).size === v.pool.length && poolLetters(v.pool as string[], seconds).length >= 7;
  const pool = validPool ? v.pool as string[] : DEFAULT_OPTIONS.pool;
  const cardPool = Array.isArray(v.cardPool) && v.cardPool.every(card => DEAL_CARDS.includes(card as CardName)) && new Set(v.cardPool).size === v.cardPool.length && v.cardPool.length >= 4 ? v.cardPool as CardName[] : DEFAULT_OPTIONS.cardPool;
  const legal = kingChoices('powers');
  const findKing = (value: unknown) => {
    const choice = value as KingChoice | null | undefined;
    return legal.find(c => c.king === choice?.king && c.power === choice.power);
  };
  const king = findKing(v.king === undefined ? DEFAULT_OPTIONS.king : v.king) ?? null;
  const opponentKing = findKing(v.opponentKing);
  return botOptions({ pool, seconds: validPool ? seconds : DEFAULT_OPTIONS.seconds, arrangement: v.arrangement === 'manual' ? 'manual' : 'random', cardPool, king,
    ...(opponentKing ? { opponentKing } : {}), ...(isSpeedPreset(v.speed) && v.speed !== 'off' ? { speed: v.speed, ...(isWholePreset(v.whole) && SPEED_TIMES[v.speed].eachTurn ? { whole: v.whole } : {}) } : {}) }, validPool ? v.lineup : undefined);
}

/** Preview a power or card before it is enabled. Keep the draft's kings, hand and board settings. */
export function previewRules(base: Readonly<Rules>): Rules {
  return { ...base, ...rulesOf('both', base.kings, base.hands) };
}

/** The engine deals the kings and the four shared cards. The player and computer can each have a chosen king. */
export function rulesFor(setup: GameType, random: () => number = Math.random, options: Pick<GameOptions, 'cardPool' | 'king' | 'opponentKing'> = DEFAULT_OPTIONS, player: Color = 0): Partial<Rules> {
  if (setup === 'pieces') return rulesOf('pieces', [null, null], [[], []]);
  const pick = () => randomKing(setup, random);
  const mine = hasPowers(setup) ? shownKing(setup, options.king) : null;
  const dealt: [KingChoice | null, KingChoice | null] = hasPowers(setup) ? [pick(), pick()] : [null, null];
  if (mine) dealt[player] = mine;
  if (mine && options.opponentKing) dealt[player ^ 1] = shownKing(setup, options.opponentKing);
  const hand = hasCards(setup) ? PLAY_CONFIG.dealHand(options.cardPool, { kings: dealt }, random) : [];
  return rulesOf(setup, dealt, [hand, hand]);
}
/** A dealt back rank from the pool, with two different special types at least when the pool has them: two Archers or two Maesters alone are not enough. */
export function dealArmy(pool: readonly string[] = POOL_KINDS, random: () => number = Math.random, seconds: readonly string[] = DOUBLE_KINDS): string {
  return PLAY_CONFIG.drawArmy(random, poolLetters(pool, seconds));
}
/** Ready clears the deal code. A full manual start can have two different orders. */
export function startingRank(game: Pick<Game, 'backRank'> & Partial<Pick<Game, 'positionAfter'>>, side: Color): string {
  if (game.backRank || !game.positionAfter) return game.backRank;
  const board = toFen(game.positionAfter(0)).split(' ')[0];
  if (!/^[a-z]{8}\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/[A-Z]{8}$/.test(board)) return '';
  return (side ? board.slice(0, 8) : board.slice(-8)).toUpperCase();
}

/** Check the actual board on a manual rematch. A set exercise has no lineup to deal for. */
export function rulesOn(back: string | Game, ...deal: Parameters<typeof rulesFor>): Partial<Rules> {
  const start = typeof back === 'string' ? back : startingRank(back, 0) && back.positionAfter(0);
  const promotion = matchPromotions(typeof start === 'string' ? { backRank: start } : { fen: toFen(start) });
  return dealAgain(() => ({ ...rulesFor(...deal), ...promotion }), rules => !!start && hasCards(deal[0]) && wonAtOnce(start, rules), rules => handKey(rules.hands?.[0]));
}
/** An army for kings and cards that stay, by the same rule. */
const armyFor = (rules: Partial<Rules>, options: GameOptions, random: () => number): string =>
  dealAgain(() => dealArmy(options.pool, random, options.seconds), back => !!rules.hands?.[0].length && wonAtOnce(back, rules));

/** The accepted choices: the stored setup, the level of the save, the stored side choice. */
export interface Choices { setup: GameType; level: Level; sideChoice: SideChoice; options?: GameOptions }
export interface NewGameDraft extends Choices {
  options: GameOptions;
  /** The side of the player. A stored Random reads as Light. */
  player: Color;
  back: string;
  /** A fixed start, such as the short battle (first/battle.ts). `back` is then empty. */
  fen?: string;
  /** The match so far, for one more try from a turn of a finished match. */
  moves?: readonly string[];
  rules: Partial<Rules>;
  /** A preview of the first position. It is never the live game. */
  game: Game;
}
export function createDraft(choices: Choices, random: () => number = Math.random, back?: string): NewGameDraft {
  const options = botOptions(choices.options ?? DEFAULT_OPTIONS), player = resolveSide(choices.sideChoice);
  back ??= options.lineup?.order;
  const rules = rulesOn(back ?? '', choices.setup, random, options, player);
  back ??= armyFor(rules, options, random);
  Object.assign(rules, matchPromotions({ backRank: back }));
  return { ...choices, options, player, back, rules, game: new Game(back, rules) };
}
/**
 * A change in the New game panel. The level keeps the same game. A side change moves the chosen kings to their new sides.
 * The game type, card pool and king choices deal the kings and cards again.
 * The piece kinds deal a new army. An unchanged value changes nothing.
 */
export function changeDraft(draft: NewGameDraft, change: Partial<Choices>, random: () => number = Math.random): NewGameDraft {
  // A change ends a fixed start: the same choices get an ordinary army.
  const { fen, moves, ...plain } = draft;
  if (fen || moves) draft = createDraft(plain, random);
  const next: NewGameDraft = { ...draft, ...change, options: botOptions(change.options ?? draft.options) };
  if (change.sideChoice !== undefined && change.sideChoice !== draft.sideChoice) next.player = resolveSide(change.sideChoice);
  const was = draft.options, now = next.options;
  const pool = now.pool.join() !== was.pool.join() || now.seconds?.join() !== was.seconds?.join();
  const changedKings = JSON.stringify([now.king, now.opponentKing]) !== JSON.stringify([was.king, was.opponentKing]);
  const deal = next.setup !== draft.setup || now.cardPool.join() !== was.cardPool.join() || changedKings || next.player !== draft.player && hasPowers(next.setup);
  const orderChanged = now.lineup?.order !== was.lineup?.order, draw = (pool || orderChanged) && !now.lineup;
  if (orderChanged && now.lineup) next.back = now.lineup.order;
  if (deal) next.rules = draw ? rulesFor(next.setup, random, now, next.player) : rulesOn(next.back, next.setup, random, now, next.player);
  if (draw) next.back = armyFor(next.rules, now, random);
  if (draw || orderChanged) next.rules = { ...next.rules, ...matchPromotions({ backRank: next.back }) };
  if (!deal && orderChanged) return previewOrder(next, next.back, random);
  if (pool || deal) next.game = new Game(next.back, next.rules);
  return next;
}
/** A kept order gets a fresh shared hand only if this one gives immediate mate. Keep the actual kings. */
function previewOrder(draft: NewGameDraft, back: string, random: () => number): NewGameDraft {
  let rules: Partial<Rules> = { ...draft.rules, ...matchPromotions({ backRank: back }) };
  if (hasCards(draft.setup) && wonAtOnce(back, rules)) {
    const kings = draft.game.rules.kings;
    rules = dealAgain(() => {
      const hand = PLAY_CONFIG.dealHand(draft.options.cardPool, { kings }, random);
      return { ...rulesOf(draft.setup, kings, [hand, hand]), ...matchPromotions({ backRank: back }) };
    }, candidate => wonAtOnce(back, candidate), candidate => handKey(candidate.hands?.[0]));
  }
  return { ...draft, back, rules, game: new Game(back, rules) };
}
/** An explicit Random rolls again even when the page already shows Random. */
export function withLineup(draft: NewGameDraft, choice: BotLineup | undefined, random: () => number): NewGameDraft {
  if (!canChooseLineup(draft.options) || draft.fen || draft.moves || draft.game.history.length) return draft;
  const { lineup, ...options } = draft.options;
  if (!choice) {
    const back = armyFor(draft.rules, options, random);
    const rules = { ...draft.rules, ...matchPromotions({ backRank: back }) };
    return { ...draft, options, back, rules, game: new Game(back, rules) };
  }
  // Swapping a random draw back into place restores Random without drawing again.
  if (lineup?.fromRandom && choice.fromRandom && choice.base === lineup.base && choice.order === lineup.base) {
    return previewOrder({ ...draft, options }, lineup.base, random);
  }
  const checked = readLineup(choice);
  if (!checked || (checked.order !== checked.base && checked.base !== (lineup?.base ?? draft.back))) return draft;
  return changeDraft(draft, { options: { ...options, lineup: checked } }, random);
}
/** A new random king for the Bot (on each New Game entry and on Random king): the deal follows it, so the shown king is the played king. */
export const rollBotKing = (draft: NewGameDraft, random: () => number = Math.random): NewGameDraft =>
  changeDraft(draft, { options: { ...draft.options, opponentKing: randomKing(draft.setup, random) } }, random);
/** The match that Home shows: the same kings, cards and army. Only a draft without a rival gets a random one. */
export function quickDraft(candidate: NewGameDraft, custom = customSetupEnabled()) {
  const options = mvpOptions(candidate.options, custom);
  const draft = changeDraft(candidate, { options, sideChoice: 'light' });
  return draft.options.opponentKing ? draft : rollBotKing(draft);
}
/** A new player's first Bot game deals the army that Home teaches. Later games draw at random, and so does a pool that the player changed. */
export function firstArmy(draft: NewGameDraft, first: boolean, random: () => number = Math.random): NewGameDraft {
  if (draft.fen) draft = changeDraft(draft, {}, random);
  const { pool, seconds } = draft.options, whole = poolLetters(pool, seconds) === poolLetters(POOL_KINDS);
  const back = first && whole ? FIRST_DEAL : draft.back === FIRST_DEAL ? draft.options.lineup?.order ?? armyFor(draft.rules, draft.options, random) : draft.back;
  if (back === draft.back) return draft;
  const rules = { ...draft.rules, ...matchPromotions({ backRank: back }) };
  return { ...draft, back, rules, game: new Game(back, rules) };
}
/** The live game of an accepted candidate: the same army (or the fixed start), kings and hands, in a new Game. */
export function startOf(draft: NewGameDraft): Game {
  const game = new Game(draft.fen ? undefined : draft.back, draft.rules);
  if (draft.fen) game.load(game.context.fromFen(draft.fen));
  if (draft.moves) game.playLan([...draft.moves]);
  return game;
}

const ORDER: readonly PieceType[] = [K, A, S, G, M, O, L];
/** The army row: each piece type of one side one time, the king first and the pawn last, with its count. */
export function armyTypes(game: Game, side: Color): { type: PieceType; count: number }[] {
  const codes = [...(game.history[0]?.pos ?? game.pos).board].filter(code => code && colorOf(code) === side), counts = new Map<PieceType, number>();
  for (const code of codes) counts.set(typeOf(code) as PieceType, (counts.get(typeOf(code) as PieceType) ?? 0) + 1);
  const rank = (type: PieceType) => type === P ? 99 : ORDER.includes(type) ? ORDER.indexOf(type) : 10 + type;
  return [...counts].sort(([a], [b]) => rank(a) - rank(b)).map(([type, count]) => ({ type, count }));
}
