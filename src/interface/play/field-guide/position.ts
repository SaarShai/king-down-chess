import { GameRules } from '../../../game-rules';
import { K, KINGS, LETTERS, NAMES, PLAIN_KINGS, TAG_POWER, colorOf, sqName, typeOf,
  type CardName, type KingName, type Move, type Position, type PowerName } from '../../../rules/engine';
import { gameConfig, type GameMode } from '../../../rules/game-config';
import type { Rules } from '../../../rules/rules';
import { CARD_CATALOG } from '../../../content/cards';
import { targetOf } from '../turn';

/** The reviewed examples and a move the reader tries share the same position, rules and drawing. */
export function guideRules(mode: GameMode, kings: Rules['kings'], hands: Rules['hands']) {
  return gameConfig('play').rules(mode, kings, hands);
}

export function topicRules(id: string, deathTouchReach?: boolean) {
  const kings = Object.entries(KINGS) as [KingName, readonly PowerName[]][];
  const [section, key] = id.split('/');
  const power = key as PowerName, king = section === 'power' ? kings.find(([, powers]) => powers.includes(power))![0] : undefined;
  const card = section === 'card' ? CARD_CATALOG.find(c => c.id === key) : undefined;
  const hand: CardName[] = key === 'MirrorB' ? ['MirrorB', 'Freeze'] : card ? [key as CardName] : [];
  const context = new GameRules({ ...guideRules(king ? 'powers' : card ? 'cards' : 'pieces',
    [king ? { king, power } : null, null], [hand, []]), ...(power === 'DeathTouch' && deathTouchReach !== undefined && { deathTouchReach }) });
  return { section, key, power, king, card, context };
}

export function action(move: Move, lan: string) {
  const role = move.pass ? 'pass' : move.shove ? 'shove' : move.swap ? 'swap' : move.drop ? 'drop'
    : move.promo ? 'restore' : move.captures.length > 1 ? 'chain' : move.captures.length
    ? move.from === move.to ? 'shoot' : 'capture' : move.from === move.to ? 'mark' : 'move';
  return { from: sqName(move.from), aim: sqName(targetOf(move)), to: sqName(move.to), role,
    source: move.power ? TAG_POWER[move.power] : 'ordinary', captures: move.captures.map(sqName),
    ...(move.pushes && { pushes: move.pushes.map(({ from, to }) => ({ from: sqName(from), to: sqName(to) })) }),
    ...(move.selfRemove && { selfRemove: true }), ...(move.shove && { pushTo: sqName(move.shove.to) }),
    ...(move.drop || move.promo ? { form: LETTERS[(move.drop ?? move.promo)!] } : {}), lan };
}

export function visibleCells(context: GameRules, pos: Position, window: readonly number[], icons: Record<string, { label: string; image: string }>) {
  return window.map(square => {
    const value = pos.board[square], side = colorOf(value), type = typeOf(value);
    const army = side ? 'black' : 'white', icon = value ? army + '/' + LETTERS[type] : undefined;
    if (icon && !icons[icon]) {
      const art = type === K ? 'king-' + (context.rules.kings[side]?.king ?? PLAIN_KINGS[side]).toLowerCase() : NAMES[type];
      icons[icon] = { label: (side ? 'Black ' : 'White ') + NAMES[type][0].toUpperCase() + NAMES[type].slice(1), image: '/ui/pieces/' + art + (side ? '-b.webp' : '-w.webp') };
    }
    const marks: string[] = [];
    pos.marks?.forEach((mark, by) => {
      if (!mark || (mark.left ?? 1) <= 0 || !value) return;
      if (mark.all && side === by) marks.push('firewall');
      else if (mark.sq === square || mark.ring?.includes(square)) marks.push(context.markKind((by ^ 1) as 0 | 1, by as 0 | 1, mark.ward) === 'warded' ? 'ward' : 'freeze');
    });
    return { square: sqName(square), piece: value ? { type: LETTERS[type], side: army } : null, icon, tile: null, marks };
  });
}
