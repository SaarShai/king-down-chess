import { crownWins } from '../crowns/road';
import { rivalRecord } from '../rivals';
import { kingLabel } from '../texts';
import { FLAGS } from './court-parts';

/** Crown wins are a subset of each score. Either local record may outlive the other. */
export function courtScores() {
  const earned = crownWins();
  return FLAGS.map(king => {
    const crowns = earned[king] ?? 0, score = rivalRecord(kingLabel(king, 0)) ?? { you: 0, king: 0, draws: 0 };
    return { ...score, you: Math.max(score.you, crowns), crowns };
  });
}
