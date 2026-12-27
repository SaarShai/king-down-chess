import type { DramaMove, Stood } from '../drama';

/** Every tap stages one bite. Undo returns the last victim, even halfway through a strike. */
export function chainTally() {
  const captures: Stood[] = [];
  return {
    captures,
    stage({ piece, captured }: Pick<DramaMove, 'piece' | 'captured'>) {
      if (piece === 'beast') captures.push(...captured);
    },
    undo() { captures.pop(); },
  };
}
