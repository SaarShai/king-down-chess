/**
 * The Solo Gauntlet screens: shared view types and view helpers.
 * The six run types copy the frozen contract of `src/gauntlet/types.ts` word for word, so the run
 * code plugs into these screens with no change. This module imports types only from the run code's
 * neighbours (rules, bot skill) and the display labels of the game (king, power and card names).
 */
import './gauntlet.css';
import type { SkillName } from '../../ai/skill';
import { kingDisplayName } from '../../king-label';
import { POWER_NAME, cardName } from '../../powers-ui';
import { RELEASED_CARDS } from '../../content/cards';
import { LETTERS, NAMES, type PieceType } from '../../rules/engine';
import type { CardName, KingChoice, KingName } from '../../rules/rules';
import { cardArt as cardFile, pieceArt as stillArt } from '../play/piece-art';

// ---- Frozen run contract (must stay equal to src/gauntlet/types.ts) ----
export type GauntletMode = 'daily' | 'practice';
export type BattleStatus = 'locked' | 'current' | 'won-clean' | 'won-retry' | 'lost';
export type BossArchetypeId =
  | 'border-patrol' | 'iron-vanguard' | 'archer-volley' | 'ogre-phalanx' | 'frost-warden'
  | 'flame-champion' | 'sky-raider' | 'spirit-bastion' | 'mud-juggernaut' | 'shadow-sovereign';
export interface BattleSpec {
  index: 0 | 1 | 2 | 3 | 4; tierLabel: string; title: string; subtitle: string; archetype: BossArchetypeId;
  skill: SkillName; bossBack: string; bossKing: KingChoice | null; bossHand: readonly CardName[];
}
export interface DraftOption {
  id: string; kind: 'card' | 'piece' | 'king' | 'arrange'; title: string; subtitle: string; card?: CardName;
  replaceIndex?: number; oldPiece?: string; newPiece?: string; king?: KingChoice; newBack?: string;
}
export interface GauntletRunState {
  version: 1; id: string; mode: GauntletMode; dateKey: string | null; seed: string; dailyNumber: number | null;
  battleIndex: number; hearts: number; maxHearts: number; playerBack: string; playerKing: KingChoice; playerHand: CardName[];
  battles: BattleSpec[]; outcomes: BattleStatus[]; battleTurns: number[]; totalTurns: number; totalCaptures: number;
  activeStartFen: string | null; activeMoves: string[]; activeStaged: string[]; pendingDraft: DraftOption[] | null;
  status: 'selecting' | 'playing' | 'drafting' | 'won' | 'lost';
}
export interface GauntletShareSummary {
  mode: GauntletMode; dateKey: string | null; dailyNumber: number | null; seed: string; status: 'won' | 'lost';
  battlesCleared: number; totalBattles: 5; heartsLeft: number; maxHearts: number; totalTurns: number;
  outcomes: readonly BattleStatus[]; playerBack: string; playerKing: KingChoice; playerHand: readonly CardName[];
  starPiece: PieceType | null; streak: number;
}

// ---- Screen-only types (not part of the frozen contract) ----
/** One starting warband on the Start folio. The run code's starter generator maps to this shape. */
export interface StarterView { id: string; title: string; subtitle: string; back: string; king: KingChoice; hand: readonly CardName[] }
export interface ResumableGauntlet { battleIndex: number; warbandName: string }
/** What each screen gives back: its root element, a redraw, a focus entry and a teardown. */
export interface GauntletView<M> { element: HTMLElement; update(model: M): void; focus(): void; dispose(): void }
export type ShareOutcome = 'shared' | 'copied' | 'downloaded';

export const TOTAL_BATTLES = 5;
export const TIER_LABELS = ['Outpost', 'Vanguard', 'Champion', 'Warden', 'Sovereign'] as const;

// ---- Words ----
/** The owner's words in a line from the run code: "Hop", "Sky", "Lift", "Earth", and "capture" (never "take"). */
export const ownerWords = (text: string): string => text
  .replace(/\bSky\s*Lift\b/g, 'Lift').replace(/\bDeathTouch\b/g, 'Death Touch').replace(/\bMud\b/g, 'Earth').replace(/\bVault\b/g, 'Hop').replace(/\bvault\b/g, 'hop')
  .replace(/\bStratus\b/g, 'Sky').replace(/\bstratus\b/g, 'sky')
  .replace(/\btak(e|es|en|ing)\b/g, (_m, end: string) => ({ e: 'capture', es: 'captures', en: 'captured', ing: 'capturing' })[end]!)
  .replace(/\bTak(e|es|en|ing)\b/g, (_m, end: string) => ({ e: 'Capture', es: 'Captures', en: 'Captured', ing: 'Capturing' })[end]!);

/** Joins parts as sentences, each with one full stop: "Ogre Wall. Ogres push forward. Earth King · March." */
export const sentences = (...parts: string[]): string =>
  parts.map(part => part.trim()).filter(Boolean).map(part => /[.!?]$/.test(part) ? part : `${part}.`).join(' ');
/** "Daily #12" or "Gauntlet". */
export const modeSeal = (mode: GauntletMode, dailyNumber: number | null): string =>
  mode === 'daily' && dailyNumber ? `Daily #${dailyNumber}` : mode === 'daily' ? 'Daily' : 'Gauntlet';
/** "Daily #12 · 2026-12-10", or the seal alone with no date. */
export const dailyLine = (dailyNumber: number | null, dateKey: string | null): string =>
  [modeSeal('daily', dailyNumber), dateKey].filter(Boolean).join(' · ');
export const heartsText = (hearts: number, max: number): string => `${Math.max(0, hearts)}/${max}`;
export const heartsLabel = (hearts: number, max: number): string =>
  `${Math.max(0, hearts)} of ${max} ${max === 1 ? 'heart' : 'hearts'} left`;
export const turnsText = (turns: number): string => `${turns} ${turns === 1 ? 'turn' : 'turns'}`;
export const cardsCount = (n: number): string => n === 0 ? 'No cards' : `${n} ${n === 1 ? 'card' : 'cards'}`;

const STATUS_WORDS: Record<BattleStatus, string> = {
  locked: 'not yet fought', current: 'now', 'won-clean': 'won', 'won-retry': 'won after a retry', lost: 'lost',
};
export interface BattleNode { index: number; status: BattleStatus; label: string }
/**
 * The five wax seals. A missing outcome is `locked`; the battle at `battleIndex` shows `current`
 * while the run is live. Pass `battleIndex = -1` for a finished run.
 */
export function battleNodes(outcomes: readonly BattleStatus[], battleIndex: number): BattleNode[] {
  return Array.from({ length: TOTAL_BATTLES }, (_, index) => {
    const known = outcomes[index] ?? 'locked';
    const status: BattleStatus = index === battleIndex && known === 'locked' ? 'current' : known;
    return { index, status, label: `Battle ${index + 1} of ${TOTAL_BATTLES}: ${STATUS_WORDS[status]}` };
  });
}

/** "Sky King". */
export const kingName = (choice: Pick<KingChoice, 'king'>): string => `${kingDisplayName(choice.king)} King`;
/** "Sky King · Flight". */
export const kingLine = (choice: KingChoice | null): string =>
  choice ? `${kingName(choice)} · ${POWER_NAME[choice.power] ?? choice.power}` : 'No king power';
export const cardLabel = (card: CardName): string => ownerWords(cardName(card));
/** "Freeze, Hop", or "No cards". */
export const handLine = (hand: readonly CardName[]): string => hand.length ? hand.map(cardLabel).join(', ') : 'No cards';
/** "Archer" for "A"; the letter itself when no piece has it. */
export function pieceName(letter: string): string {
  const type = LETTERS.indexOf(letter.toUpperCase());
  const name = type > 0 ? NAMES[type] : '';
  return name ? name[0].toUpperCase() + name.slice(1) : letter;
}

const STARTER_PLAYSTYLES: Readonly<Record<string, string>> = {
  'Royal Host': 'Open lanes for your Queen and Rooks.',
  'Archer Host': 'Capture from 2 squares away without moving.',
  'Maester Host': 'Swap your Maesters with friendly pieces next to them.',
  'Ogre Host': 'Push pieces aside to open lanes.',
  'Paladin Host': 'Hop over friendly pieces and trade for key pieces.',
  'Beast Host': 'Capture up to 3 enemy pieces in 1 turn.',
  'Guard Host': 'Block lanes with a piece that only a King can capture.',
};
export const starterPlaystyle = (starter: StarterView): string =>
  STARTER_PLAYSTYLES[starter.title] ?? ownerWords(starter.subtitle);

// ---- Art (existing files only) ----
const PIECE_ART = new Set(['pawn', 'knight', 'bishop', 'rook', 'queen', 'archer', 'paladin', 'guard', 'maester', 'beast', 'ogre']);
/** A piece portrait (play/piece-art.ts); the king uses its king's crest piece. Null when no art exists. */
export function pieceArt(letter: string, side: 'w' | 'b' = 'w', king: KingName = 'Spirit'): string | null {
  const type = LETTERS.indexOf(letter.toUpperCase());
  const name = type > 0 ? NAMES[type] : '';
  if (name === 'king') return stillArt(`king-${king.toLowerCase()}-${side}`);
  return PIECE_ART.has(name) ? stillArt(`${name}-${side}`) : null;
}
export function cardArt(card: CardName): string {
  const art = RELEASED_CARDS.find(entry => entry.id === card)?.art;
  return cardFile(art ? `/${art}` : '/ui/cards/back.webp');
}
export const emblemArt = (king: KingName): string => `/ui/emblems/${king.toLowerCase()}.webp`;
/** The bot portrait for a battle: the three existing faces grow with the ladder. */
export const bossPortrait = (index: number): string =>
  `/interface/computer-king-${index <= 1 ? 1 : index <= 3 ? 2 : 3}-96.webp`;

// ---- DOM ----
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
export function img(src: string, className = '', alt = ''): HTMLImageElement {
  const node = el('img', className);
  node.src = src;
  node.alt = alt;
  node.decoding = 'async';
  node.draggable = false;
  return node;
}
let nextId = 0;
export const viewId = (prefix: string): string => `${prefix}-${++nextId}`;

/** The warband as a row of piece portraits, with the king crest and the cards beside it. */
export function warbandStrip(back: string, king: KingChoice, hand: readonly CardName[], label = 'Your warband'): HTMLElement {
  const strip = el('div', 'kd-gauntlet-warband');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', `${label}: ${[...back].map(pieceName).join(', ')}. ${kingLine(king)}. Cards: ${handLine(hand)}.`);
  const pieces = el('div', 'kd-gauntlet-pieces');
  pieces.setAttribute('aria-hidden', 'true');
  for (const letter of back) {
    const src = pieceArt(letter, 'w', king.king);
    pieces.append(src ? img(src, 'kd-gauntlet-piece') : el('span', 'kd-gauntlet-piece kd-gauntlet-piece-letter', letter));
  }
  const crest = el('div', 'kd-gauntlet-crest');
  crest.setAttribute('aria-hidden', 'true');
  crest.append(img(emblemArt(king.king), 'kd-gauntlet-emblem'), el('span', 'kd-gauntlet-crest-text', kingLine(king)));
  const cards = el('div', 'kd-gauntlet-hand');
  cards.setAttribute('aria-hidden', 'true');
  if (hand.length) for (const card of hand) {
    const chip = el('span', 'kd-gauntlet-hand-card');
    chip.append(img(cardArt(card), 'kd-gauntlet-hand-art'), el('span', '', cardLabel(card)));
    cards.append(chip);
  } else cards.append(el('span', 'kd-gauntlet-muted', 'No cards'));
  strip.append(pieces, crest, cards);
  return strip;
}

/** The five seals as a list, for the HUD and the Chronicle. */
export function sealRow(nodes: readonly BattleNode[], className = 'kd-gauntlet-seals'): HTMLOListElement {
  const list = el('ol', className);
  list.setAttribute('aria-label', 'Battles');
  for (const node of nodes) {
    const seal = el('li', 'kd-gauntlet-seal');
    seal.dataset.status = node.status;
    seal.setAttribute('aria-label', node.label);
    if (node.status === 'current') seal.setAttribute('aria-current', 'step');
    seal.append(el('span', 'kd-gauntlet-seal-mark', String(node.index + 1)));
    list.append(seal);
  }
  return list;
}

/** Keep Tab inside a modal surface: the controls list is in tab order. */
export function trapTab(event: KeyboardEvent, controls: readonly HTMLElement[]): void {
  if (event.key !== 'Tab' || !controls.length) return;
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const at = controls.indexOf(active as HTMLElement);
  const next = event.shiftKey ? (at <= 0 ? controls.length - 1 : at - 1) : (at === -1 || at === controls.length - 1 ? 0 : at + 1);
  event.preventDefault();
  controls[next].focus();
}
