/** The fair-band cards of the Gauntlet, the legal player kings and their display labels. */
import type { CardName, KingChoice, KingName, PowerName } from '../rules/engine';
import { kingDisplayName } from '../king-label';
import { cardName, POWER_NAME } from '../powers-ui';
import { DEFAULT_DEAL } from '../content/cards';

export const DEAL_CARDS: readonly CardName[] = DEFAULT_DEAL;

/** The player kings: always-on powers under `POWERS_BALANCED`, so a king and a hand can go together. */
export const ALWAYS_ON: readonly KingChoice[] = Object.freeze([
  { king: 'Spirit', power: 'HolyLight' },
  { king: 'Spirit', power: 'Mercy' },
  { king: 'Shadow', power: 'DeathTouch' },
  { king: 'Shadow', power: 'Darkness' },
  { king: 'Mud', power: 'March' },
] as KingChoice[]);

export const cardLabel = cardName;
export const powerLabel = (power: PowerName): string => POWER_NAME[power];

/** The player-facing name of a king: `Stratus` is "Sky", `Mud` is "Earth" (src/king-label.ts). */
export const kingName = (king: KingName): string => kingDisplayName(king);

/** "Spirit King · Holy Light", or "Plain King" for a king with no power. */
export const kingLabelText = (k: KingChoice | null): string => (k ? `${kingName(k.king)} King · ${powerLabel(k.power)}` : 'Plain King');

export const sameKing = (a: KingChoice | null, b: KingChoice | null): boolean => (a?.king ?? null) === (b?.king ?? null) && (a?.power ?? null) === (b?.power ?? null);

/** True when `k` is one of `ALWAYS_ON`. */
export const isAlwaysOn = (k: KingChoice | null): boolean => !!k && ALWAYS_ON.some(x => sameKing(x, k));
