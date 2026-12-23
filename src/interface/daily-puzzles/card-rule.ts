import type { Game } from '../../game';
import { cardName } from '../../powers-ui';
import { TAG_POWER } from '../../rules/engine';
import { cardLine, pieces } from '../play/texts';

/** A hand can include a second card. Name the relevant rule without showing a move or choosing a target. */
export function dailyCardRule(game: Game, firstAction: string): string | undefined {
  const hand = game.rules.hands[game.pos.turn];
  if (!hand.length) return;
  const tag = hand.length > 1 ? game.legal.find(m => m.power && game.context.toLan(game.pos, m) === firstAction)?.power : undefined;
  const card = tag && hand.includes(TAG_POWER[tag]) ? TAG_POWER[tag] : hand[0];

  if (card === 'Salvation' || card === 'Sacrifice') {
    // Name every available return, even when only one of the choices wins.
    const names = new Set<string>();
    for (const move of game.legal) {
      const piece = move.drop ?? move.promo;
      if (move.power && TAG_POWER[move.power] === card && piece) names.add(pieces[piece].name);
    }
    if (names.size && names.size <= 2) {
      const who = [...names].join(' or ');
      return card === 'Salvation' ? `Salvation returns your ${who} to your back rank.`
        : `Sacrifice turns a pawn into your lost ${who}.`;
    }
  }
  if (card === 'Burn') return 'Burn · Capture like a queen in the four centre squares. No pawn or king.';
  const name = cardName(card);
  const rule = cardLine(card).replace(/; ([a-z])/g, (_, letter: string) => '. ' + letter.toUpperCase());
  return rule.startsWith(name + ' ') ? rule : `${name} · ${rule}`;
}
