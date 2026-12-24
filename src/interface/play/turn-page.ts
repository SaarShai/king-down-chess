import { sqName, typeOf, type Move, type Position } from '../../rules/engine';
import { pieces, spentName } from './texts';
import type { DraftTurn } from './turn';

const RELOCATIONS = new Set<string>(['strike', 'haste', 'flight', 'march', 'leap', 'vault']);

// Keep the full narrator for choices, chains, pushes, promotions and other special moves.
// A line always represents exactly one press of Undo, including a mark before a move.
export function turnRows(turn: DraftTurn) {
  if (turn.open || turn.chain || !turn.canFinish || turn.steps.length > 2) return;
  const rows = [];
  for (const { before, move } of turn.steps) {
    const actor = before.board[move.from];
    if (!actor || move.promo || move.drop || move.shove || move.castle || move.swap || move.via) return;
    const from = sqName(move.from), to = sqName(move.to);
    const name = pieces[typeOf(actor)].name;
    if (move.power === 'ward' || move.power === 'freeze') {
      rows.push({ move, before, name: spentName(move), route: name + ' on ' + from });
    } else if (move.power) {
      // A card that only carries a piece to another square reads like a move under the card's name.
      if (!RELOCATIONS.has(move.power) || move.captures.length || move.to === move.from) return;
      rows.push({ move, before, name: spentName(move), route: `${name} ${from} → ${to}` });
    } else {
      const capture = move.captures[0];
      if (move.captures.length > 1 || (capture != null && capture !== move.to)) return;
      const victim = capture == null ? '' : pieces[typeOf(before.board[capture])].name;
      rows.push({ move, before, name, route: from + (victim ? ' × ' : ' → ') + to, victim });
    }
  }
  return rows;
}

export function turnPage(rows: NonNullable<ReturnType<typeof turnRows>>,
  portrait: (move: Move, before: Position) => HTMLImageElement) {
  const page = document.createElement('ol');
  page.className = 'turn-page';
  page.setAttribute('aria-label', 'Your turn. Undo removes the last step.');
  for (const { move, before, name, route, victim } of rows) {
    const row = document.createElement('li'), actor = document.createElement('strong'), path = document.createElement('span');
    const figure = portrait(move, before);
    if (move.power) figure.classList.add('turn-card');
    actor.textContent = name;
    if (victim) {
      const detail = document.createElement('small');
      detail.textContent = 'Captures ' + victim;
      actor.append(detail);
    }
    path.textContent = route;
    row.append(figure, actor, path);
    page.append(row);
  }
  return page;
}
