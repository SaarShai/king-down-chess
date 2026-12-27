import { colorOf, NAMES, TAG_POWER, type Color, type Move, type PieceType, type Position } from '../../rules/engine';
import type { CardName } from '../../rules/rules';
import { pieceArt } from './piece-art';

/** The armed moves are already legal. A choice repeated on seven stones needs one portrait. */
export function reserveChoices(moves: readonly Move[]) {
  const options = new Set<PieceType>();
  for (const move of moves) {
    const type = move.power === 'salvation' ? move.drop : move.power === 'sacrifice' ? move.promo : undefined;
    if (type && !move.pass) options.add(type);
  }
  return [...options].map(type => NAMES[type][0].toUpperCase() + NAMES[type].slice(1));
}

/** Only the picture changes. Keep the card's own name, cost, focus and tap target. */
export function showReserve(card: HTMLElement, side: Color, moves: readonly Move[]) {
  const names = reserveChoices(moves), key = names.join(', ');
  let art = card.querySelector<HTMLElement>('.play-reserve');
  if (!names.length) { art?.remove(); return; }
  if (art?.dataset.types !== key) {
    art?.remove();
    art = document.createElement('span');
    art.className = 'play-reserve';
    art.dataset.types = key;
    art.setAttribute('aria-hidden', 'true');
    const count = names.length > 4 ? 3 : names.length;
    for (const name of names.slice(0, count)) {
      const piece = new Image();
      piece.alt = '';
      piece.src = pieceArt(name.toLowerCase() + (side ? '-b' : '-w'));
      art.append(piece);
    }
    if (count === 1 || names.length > count) art.append(count === 1 ? key : '+' + (names.length - count));
    card.append(art);
  }
  card.setAttribute('aria-description', [card.getAttribute('aria-description'), key].filter(Boolean).join(' '));
}

export function hasDecree(name: string) {
  return name === 'Burn' || name === 'FireStarter' || name === 'Strike' || name === 'Haste'
    || name === 'Curse' || name === 'MorphP' || name === 'Rally' || name === 'March'
    || name === 'EarthQuake' || name === 'Firewall'
    || name === 'HolyLight' || name === 'Mercy'
    || name === 'DeathTouch' || name === 'Darkness'
    || name === 'Salvation' || name === 'Sacrifice'
    || name === 'Freeze' || name === 'IceWall'
    || name === 'Mimic' || name === 'Control'
    || name === 'CrashLanding' || name === 'Flight' || name === 'SkyLift' || name === 'Vault' || name === 'Leap';
}

/** Papercraft opens the painting or the king on the board and supplies the landing beat. */
export function decreeOf(move: Move) {
  if (!move.power || move.pass) return;
  const name = TAG_POWER[move.power];
  if (hasDecree(name)) return name;
}

/**
 * The card families by what a card does to the board; each has one cast beat on the effect layer (`castIn`):
 * shift, a piece moves in a new way; trade, two pieces change squares; ward, a mark binds or guards a piece;
 * change, a piece comes or takes a new type; quake, pieces are pushed; rule, no square changes.
 */
export type CastFamily = 'shift' | 'trade' | 'ward' | 'change' | 'quake' | 'rule';
export const CAST_FAMILY: Partial<Record<CardName, CastFamily>> = {
  CrashLanding: 'shift', Strike: 'shift', Haste: 'shift', Flight: 'shift', March: 'shift', Leap: 'shift', Mimic: 'shift', Vault: 'shift', Curse: 'shift',
  Rage: 'shift', RageB: 'shift', Burn: 'shift', FireStarter: 'shift', Control: 'shift', Rally: 'shift',
  SkyLift: 'trade', FirewallB: 'trade', MorphS: 'trade',
  GiftRing: 'ward', Freeze: 'ward', IceWall: 'ward', Firewall: 'ward', Rescue: 'ward',
  Sacrifice: 'change', Salvation: 'change', Morph: 'change', MorphB: 'change', MorphP: 'change', Spawn: 'change', SpawnK: 'change', Spawn2: 'change', SpawnK2: 'change',
  EarthQuake: 'quake', EarthQuakeB: 'quake',
  // A Mirror move carries the copied card's tag, so it plays that card's beat.
  Growth: 'rule', GrowthB: 'rule', Mirror: 'rule', MirrorB: 'rule',
};

/**
 * The cast beat of a card move from `before` and its squares: shift and trade [from, to, then an Ogre's pushed piece
 * from, to], ward [each marked piece: every own piece for Firewall and a Rescue that renews it], change [each new
 * piece], quake [the centre, then each pushed piece], rule none. A card that captures has none: the capture beat wins.
 */
export function castOf(move: Move, before: Position): { family: CastFamily; squares: number[] } | undefined {
  if (!move.power || move.pass || move.captures.length) return undefined;
  const family = CAST_FAMILY[TAG_POWER[move.power]] ?? 'rule';
  const all = move.power === 'firewall' || move.power === 'rescue' && before.marks?.[before.turn]?.all;
  const squares = family === 'rule' ? []
    : family === 'ward' ? all ? [...before.board.keys()].filter(s => before.board[s] && colorOf(before.board[s]) === before.turn) : [move.to]
    : family === 'change' ? [move.to, ...move.drop2 != null ? [move.drop2] : []]
    : family === 'quake' ? [move.from, ...(move.pushes ?? []).map(p => p.to)]
    : [move.from, move.to, ...move.shove ? [move.shove.from, move.shove.to] : []];
  return { family, squares };
}
