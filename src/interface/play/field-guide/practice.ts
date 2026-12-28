import type guide from 'virtual:field-guide';
import { parseSq, sqName, type Move } from '../../../rules/engine';
import { targetOf } from '../turn';
import { sentence } from '../texts';
import { action, topicRules, visibleCells } from './position';

type Topic = typeof guide.entries[number] & { deathTouchReach?: boolean };
type Frame = Topic['demos'][number]['frames'][number];

/** A dot is a playable move from this example. Never read the player's board or its draft. */
export function practiceOn(topic: Topic, frame: Frame) {
  const { context } = topicRules(topic.id, topic.deathTouchReach);
  const before = context.fromFen(frame.fen);
  const visible = frame.cells.map(cell => parseSq(cell.square));
  const moves = context.legalMoves(before);
  const planned = frame.nextAction;
  return (square: string) => {
    const targets = new Map<string, Move>(), from = parseSq(square);
    // A card example offers only that card's destinations. A ward does not show the Rook's ordinary moves.
    const required = planned?.from === square ? planned.source : 'ordinary';
    for (const move of moves) {
      if (move.from !== from || move.pass) continue;
      const step = action(move, context.toLan(before, move));
      if (step.source !== required || step.aim === square) continue;
      if (!targets.has(step.aim) || step.lan === planned?.lan) targets.set(step.aim, move);
    }
    const destinations = [...targets.keys()].filter(s => visible.includes(parseSq(s)));
    return {
      destinations, outside: targets.size - destinations.length,
      play(to: string): Trial | undefined {
        if (!destinations.includes(to)) return;
        const move = targets.get(to)!;
        const after = context.makeMove(before, move);
        const icons = { ...topic.icons };
        return {
          cells: visibleCells(context, after, visible, icons), icons,
          origin: frame.origin, lastAction: action(move, context.toLan(before, move)),
          trace: [sqName(move.from), sqName(targetOf(move))],
          caption: sentence(before, move, false, topic.section === 'card').replace(/; (.)/g, (_, first: string) => '. ' + first.toUpperCase()),
        };
      },
    };
  };
}

export interface Trial {
  cells: Frame['cells'];
  icons: Topic['icons'];
  origin: string;
  lastAction: ReturnType<typeof action>;
  trace: string[];
  caption: string;
}
