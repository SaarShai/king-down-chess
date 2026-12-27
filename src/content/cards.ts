import type { CardName } from '../rules/rules';
import { FAIR_BAND, RELEASED_DEAL } from '../rules/registry';
import { withoutMarch } from '../rules/game-config';

interface CardEntry {
  id: CardName;
  name: string;
  availability: 'released' | 'trial';
  /** The approved painting. Null uses the rule picture named by this card's ID. */
  art: `ui/cards/${string}.webp` | null;
  fixtureId: `card-${string}`;
}

/** Deal order followed by opt-in trial entries. Mechanics and contextual rule text stay in their own modules. */
export const CARD_CATALOG = [
  { id: 'Freeze', name: 'Freeze', availability: 'released', art: 'ui/cards/freeze.webp', fixtureId: 'card-freeze' },
  { id: 'IceWall', name: 'Ice Wall', availability: 'released', art: 'ui/cards/icewall.webp', fixtureId: 'card-icewall' },
  { id: 'Strike', name: 'Strike', availability: 'released', art: 'ui/cards/strike.webp', fixtureId: 'card-strike' },
  { id: 'Haste', name: 'Haste', availability: 'released', art: 'ui/cards/haste.webp', fixtureId: 'card-haste' },
  { id: 'Flight', name: 'Flight', availability: 'released', art: 'ui/cards/flight.webp', fixtureId: 'card-flight' },
  { id: 'Sacrifice', name: 'Sacrifice', availability: 'released', art: 'ui/cards/sacrifice.webp', fixtureId: 'card-sacrifice' },
  { id: 'March', name: 'March', availability: 'released', art: 'ui/cards/march.webp', fixtureId: 'card-march' },
  { id: 'Leap', name: 'Leap', availability: 'released', art: 'ui/cards/leap.webp', fixtureId: 'card-leap' },
  { id: 'Salvation', name: 'Salvation', availability: 'released', art: 'ui/cards/salvation.webp', fixtureId: 'card-salvation' },
  { id: 'MirrorB', name: 'Mirror', availability: 'released', art: 'ui/cards/mirrorb.webp', fixtureId: 'card-mirrorb' },
  { id: 'Firewall', name: 'Firewall', availability: 'released', art: 'ui/cards/firewall.webp', fixtureId: 'card-firewall' },
  { id: 'EarthQuake', name: 'Earthquake', availability: 'released', art: 'ui/cards/earthquake.webp', fixtureId: 'card-earthquake' },
  { id: 'Burn', name: 'Burn', availability: 'released', art: 'ui/cards/burn.webp', fixtureId: 'card-burn' },
  { id: 'FireStarter', name: 'Fire Starter', availability: 'released', art: 'ui/cards/firestarter.webp', fixtureId: 'card-firestarter' },
  { id: 'Control', name: 'Control', availability: 'released', art: 'ui/cards/control.webp', fixtureId: 'card-control' },
  { id: 'Rally', name: 'Rally', availability: 'released', art: 'ui/cards/rally.webp', fixtureId: 'card-rally' },
  { id: 'MorphP', name: 'Morph', availability: 'released', art: 'ui/cards/morphp.webp', fixtureId: 'card-morphp' },
  { id: 'Mimic', name: 'Mimic', availability: 'released', art: 'ui/cards/mimic.webp', fixtureId: 'card-mimic' },
  { id: 'Vault', name: 'Hop', availability: 'released', art: 'ui/cards/vault.webp', fixtureId: 'card-vault' },
  { id: 'Curse', name: 'Curse', availability: 'released', art: 'ui/cards/curse.webp', fixtureId: 'card-curse' },
  { id: 'SkyLift', name: 'Lift', availability: 'released', art: 'ui/cards/skylift.webp', fixtureId: 'card-skylift' },
  { id: 'GiftRing', name: 'Gift Ring', availability: RELEASED_DEAL.includes('GiftRing') ? 'released' : 'trial', art: 'ui/cards/giftring.webp', fixtureId: 'card-giftring' },
  { id: 'CrashLanding', name: 'Crash Landing', availability: RELEASED_DEAL.includes('CrashLanding') ? 'released' : 'trial', art: 'ui/cards/crashlanding.webp', fixtureId: 'card-crashlanding' },
] as const satisfies readonly CardEntry[];
export type ReleasedCard = CardEntry & { availability: 'released' };
export const RELEASED_CARDS = CARD_CATALOG.filter(card => card.availability === 'released');
/** The ID of a released card. A table typed by this key fails the type check when a new card has no entry. */
export type ReleasedCardId = (typeof RELEASED_CARDS)[number]['id'];

/** Custom games use the full released list. The default deal follows its order. */
export const DEAL_CARDS: readonly CardName[] = Object.freeze(RELEASED_CARDS.map(card => card.id));
/** The fair band comes from the registry; the check keeps it inside the released cards. */
const FAIR_IDS = FAIR_BAND satisfies readonly ReleasedCardId[];
export type FairBandCard = typeof FAIR_IDS[number];
const fairIds: ReadonlySet<CardName> = new Set(FAIR_IDS);
export const FAIR_BAND_CARDS = Object.freeze(DEAL_CARDS.filter((card): card is FairBandCard => fairIds.has(card)));
export const DEFAULT_DEAL = FAIR_BAND_CARDS;

/** Keep four choices when March is the fourth card. */
export function dealPool(pool: readonly CardName[], marchEligible: boolean): readonly CardName[] {
  return withoutMarch(pool, marchEligible);
}
