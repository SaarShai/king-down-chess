// The painted board's hand-painted moments on the papercraft cards: each captured piece's collapse and each mated
// King's bow (public/moments/painted.json, the same packs as src/interface/moments). One pack is one sprite sheet of
// size x size cells, `columns` wide; its frame table is [ms, cell] pairs over `ms`.
// A pack becomes a card bank: every frame keeps the sheet's url (one GPU texture for the sheet) and names its cell, which
// AnimatedPaperPiece samples as a sub-rect. The card keeps its height and foot: the pack's body (its figure height in
// sheet px) is scaled to the board height of the bank the card shows, and its pivot is the card's hinge foot.
// Pure but for the index fetch: no three, no DOM.
import type { FramePack } from '../../interface/moments/art';
import { bankScale, type RuntimeBank, type RuntimeFrame } from '../painted/character-runtime.mjs';
import { FEEL_PORT } from './feel-mix';

export type { FramePack };
export type Army = 'white' | 'black';
/** The pieces with a painted collapse, and the King designs with a painted bow (src/interface/moments/painted.ts). */
export const COLLAPSE_PIECES = ['archer', 'beast', 'bishop', 'guard', 'knight', 'maester', 'ogre', 'paladin', 'pawn', 'queen', 'rook'] as const;
export const BOW_KINGS = ['flame', 'frost', 'mud', 'shadow', 'spirit', 'stratus'] as const;
export const collapseKey = (piece: string, army: Army) => `collapse/${piece}/${army}`;
export const bowKey = (design: string, army: Army) => `bow/${design.toLowerCase()}/${army}`;
/** Every pack key the board can ask for (22 collapses and 12 bows). */
export const MOMENT_KEYS: readonly string[] = [
  ...COLLAPSE_PIECES.flatMap(p => (['white', 'black'] as const).map(a => collapseKey(p, a))),
  ...BOW_KINGS.flatMap(k => (['white', 'black'] as const).map(a => bowKey(k, a))),
];

/** A collapse plays in COLLAPSE_MS (normal pace; the pack's own 1100 ms is slow for play), holds, then fades. */
export const COLLAPSE_MS = FEEL_PORT.collapseMs, COLLAPSE_HOLD_MS = 120, COLLAPSE_FADE_MS = 220;
/** The collapsing figure meets the floor at this part of its play (the Knight's cells 15 and 16: the dust puff). */
export const COLLAPSE_FLOOR = 0.6;
/** The bow's knee touches the floor at this part of the pack's length (the Spirit King: cells 8 and 9, 583 to 604 of 1400 ms). */
export const BOW_KNEEL = 0.42;

/** A frame of a sheet: the sheet's url and its cell. */
export interface MomentFrame extends RuntimeFrame { cell: number }
/** A card bank made from a pack: `sheet` gives the cell size and the columns. */
export interface MomentBank extends RuntimeBank { frames: MomentFrame[]; sheet: { size: number; columns: number } }
export const isMomentBank = (bank: RuntimeBank | null | undefined): bank is MomentBank => !!bank && 'sheet' in bank;

/** The board height (board px) of the figure a bank shows: its registration height at its board scale. */
export const boardHeightOf = (bank: RuntimeBank): number => bank.registrationHeightPx * bankScale(bank);

/**
 * The card bank of a pack, scaled so that its body stands `heightPx` board px tall (the height of the bank the card
 * shows), with the pivot as the foot. `base` is the moments folder url.
 */
export function momentBank(key: string, pack: FramePack, heightPx: number, base: string, army: Army = key.endsWith('/black') ? 'black' : 'white'): MomentBank {
  const [kind, who] = key.split('/');
  return {
    id: `moment-${key.replaceAll('/', '-')}`, character: kind === 'bow' ? `king-${who}` : who, army, kind: 'moment', from: 'SE', to: 'SE', facing: 'SE',
    durationMs: pack.ms, frames: pack.frames.map(([timeMs, cell]) => ({ url: base + pack.image, timeMs, cell })),
    pivot: [pack.pivot[0], pack.pivot[1]], canvasSize: [pack.size, pack.size], bodyHeightPx: pack.body, registrationHeightPx: pack.body,
    boardScale: heightPx / pack.body, sheet: { size: pack.size, columns: pack.columns },
  };
}

/**
 * A cell as a uv sub-rect of its sheet: [u0, v0, du, dv] (flipY uv: v = 1 at the sheet's top row). Cell i sits at
 * column i % columns, row floor(i / columns) from the top.
 */
export function cellUv(sheet: { size: number; columns: number }, cell: number, width: number, height: number): [number, number, number, number] {
  const col = cell % sheet.columns, row = Math.floor(cell / sheet.columns), du = sheet.size / width, dv = sheet.size / height;
  return [col * du, 1 - (row + 1) * dv, du, dv];
}

/** The pack index: painted.json, loaded once. A key with no pack (or an index that fails) gives undefined. */
export interface MomentIndex {
  /** The moments folder url (the sheets' base). */
  readonly base: string;
  /** Start the index load (a no-op when it has loaded or is in flight). */
  load(): Promise<void>;
  pack(key: string): FramePack | undefined;
}
export function createMomentIndex(o: { base?: string; fetchIndex?: () => Promise<Record<string, FramePack>> } = {}): MomentIndex {
  const base = o.base ?? `${import.meta.env?.BASE_URL ?? '/'}moments/`;
  const fetchIndex = o.fetchIndex ?? (async () => {
    const response = await fetch(`${base}painted.json`);
    if (!response.ok) throw new Error('Moment index is missing.');
    return response.json() as Promise<Record<string, FramePack>>;
  });
  let packs: Record<string, FramePack> | null = null, pending: Promise<void> | null = null;
  return {
    base,
    load() {
      if (packs) return Promise.resolve();
      pending ??= fetchIndex().then(p => { packs = p; }, () => { pending = null; });   // a failed index retries on the next load
      return pending;
    },
    pack: key => packs?.[key],
  };
}
