/** The fair-band cards of the Gauntlet, the legal player kings and their display labels. */
import type { CardName, KingChoice, KingName, PowerName } from '../rules/engine';
import { kingDisplayName } from '../king-label';

/** The eleven fair-band cards, in deal order. A draft offers only these. */
export const DEAL_CARDS: readonly CardName[] = Object.freeze([
  'Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift',
] as CardName[]);

/** The player kings: always-on powers under `POWERS_BALANCED`, so a king and a hand can go together. */
export const ALWAYS_ON: readonly KingChoice[] = Object.freeze([
  { king: 'Spirit', power: 'HolyLight' },
  { king: 'Spirit', power: 'Mercy' },
  { king: 'Shadow', power: 'DeathTouch' },
  { king: 'Shadow', power: 'Darkness' },
  { king: 'Mud', power: 'March' },
] as KingChoice[]);

const CARD_LABEL: Partial<Record<CardName, string>> = {
  Freeze: 'Freeze', Strike: 'Strike', Flight: 'Flight', Sacrifice: 'Sacrifice', Salvation: 'Salvation',
  Firewall: 'Firewall', Burn: 'Burn', Control: 'Control', Mimic: 'Mimic', Vault: 'Hop', SkyLift: 'Sky Lift',
};

/** The player-facing name of a card: `Vault` is "Hop", `SkyLift` is "Sky Lift". */
export const cardLabel = (card: CardName): string => CARD_LABEL[card] ?? card.replace(/([a-z])([A-Z])/g, '$1 $2');

const POWER_LABEL: Record<PowerName, string> = {
  Freeze: 'Freeze', IceWall: 'Ice Wall', Strike: 'Strike', Haste: 'Haste', Flight: 'Flight', Sacrifice: 'Sacrifice',
  March: 'March', Leap: 'Leap', HolyLight: 'Holy Light', Mercy: 'Mercy', DeathTouch: 'Death Touch', Darkness: 'Darkness',
};

/** The player-facing name of a king power, e.g. "Holy Light". */
export const powerLabel = (power: PowerName): string => POWER_LABEL[power];

/** The player-facing name of a king: `Stratus` is "Sky", `Mud` is "Earth" (src/king-label.ts). */
export const kingName = (king: KingName): string => kingDisplayName(king);

/** "Spirit King · Holy Light", or "Plain King" for a king with no power. */
export const kingLabelText = (k: KingChoice | null): string => (k ? `${kingName(k.king)} King · ${powerLabel(k.power)}` : 'Plain King');

export const sameKing = (a: KingChoice | null, b: KingChoice | null): boolean => (a?.king ?? null) === (b?.king ?? null) && (a?.power ?? null) === (b?.power ?? null);

/** True when `k` is one of `ALWAYS_ON`. */
export const isAlwaysOn = (k: KingChoice | null): boolean => !!k && ALWAYS_ON.some(x => sameKing(x, k));
