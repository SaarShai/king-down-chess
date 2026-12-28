import type { Game } from '../../game';
import { cardName } from '../../powers-ui';
import { TAG_POWER } from '../../rules/engine';
import { cardLine, lostNames, pieces } from '../play/texts';

/**
 * The line under the goal. A puzzle that was made while Death Touch reached 2 squares keeps that reach (season-1.ts) and says so:
 * the player's next match has the shorter one.
 */
export function dailyCardRule(game: Game): string | undefined {
  const { kings, deathTouchReach } = game.rules, rule = cardRule(game);
  if (!deathTouchReach || !kings.some(king => king?.power === 'DeathTouch')) return rule;
  const whose = kings[game.pos.turn]?.power === 'DeathTouch' ? 'your' : 'Bot’s';
  return rule ? `Earlier rules. ${rule}` : `Earlier rules: ${whose} King also reaches 2 squares ahead or back.`;
}
/** Name the rule of a lone card without showing a move. With two cards, the choice is part of the puzzle: name neither. */
function cardRule(game: Game): string | undefined {
  const hand = game.rules.hands[game.pos.turn];
  if (!hand.length) {
    const rival = game.pos.turn === 0 ? 1 : 0;
    const cards = game.rules.hands[rival];
    const returns = cards.some((id, i) => (id === 'Salvation' || id === 'Sacrifice') && !((game.pos.used?.[rival] ?? 0) >> i & 1));
    const lost = returns ? lostNames(game.pos, rival) : [];
    if (lost.length) return `Bot can bring back its ${lost.join(' or ')}.`;
    return;
  }
  if (hand.length > 1) return 'Tap a card to read its rule.';
  const card = hand[0];

  if (card === 'Salvation' || card === 'Sacrifice') {
    // Name every available return, even when only one of the choices wins.
    const names = new Set<string>();
    for (const move of game.legal) {
      const piece = move.drop ?? move.promo;
      if (move.power && TAG_POWER[move.power] === card && piece) names.add(pieces[piece].name);
    }
    if (names.size && names.size <= 2) {
      const who = [...names].join(' or ');
      return card === 'Salvation' ? `Salvation returns your ${who} to your first row.`
        : `Sacrifice turns a pawn into your lost ${who}.`;
    }
  }
  if (card === 'Burn') return 'Burn · Capture like a Queen on the 4 centre squares. Not with a pawn, Guard or King.';
  const name = cardName(card);
  const rule = cardLine(card).replace(/; ([a-z])/g, (_, letter: string) => '. ' + letter.toUpperCase());
  return rule.startsWith(name + ' ') ? rule : `${name} · ${rule}`;
}
