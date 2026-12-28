/** The base rules of an offline match, frozen on 26 December. Keep this data unchanged. The powers and the promotion come
 * by name from rules/readings.ts, so a match plays by the rules it began with. A change of the base needs a new name there. */
import type { Game } from '../game';
import type { CardName, KingChoice, Rules } from '../rules/rules';
import { matchPromotions, POWER_READINGS } from '../rules/readings';
import { crownOffer, YIELD_SCORE } from '../interface/play/yield';
import type { RulesNames, SoloRecord } from './archive-format';
import snapshot from './archive-v1.json';

export const archiveV1 = snapshot as unknown as {
  base: Rules; balanced: Partial<Rules>; pool: string; handSize: number;
  cards: readonly CardName[]; kings: readonly KingChoice[]; withCards: readonly KingChoice[];
};

/** The names that a record of version 1 stands for. */
export const namesOf = ({ version, kings, hand, reading = null, promotion = 'standard' }: Pick<SoloRecord, 'version' | 'kings' | 'hand'> & Partial<RulesNames>): RulesNames =>
  version === 1 ? { reading: kings[0] || hand.length ? 'wall' : null, promotion: 'standard' } : { reading, promotion };
export const startFen = ([white, black]: SoloRecord['rows']) => `${black.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${white} w - - 0 1`;
export function rulesOfRecord(record: Pick<SoloRecord, 'version' | 'rows' | 'kings' | 'hand'> & Partial<RulesNames>): Rules {
  const { reading, promotion } = namesOf(record), { kings, hand } = record;
  return { ...archiveV1.base, ...(reading && POWER_READINGS[reading]), ...matchPromotions({ fen: startFen(record.rows) }, promotion), kings, hands: [hand, hand] };
}

/** An offline record cannot prove the Bot's search score or the player's clock.
 * Test every necessary board condition with the most permissive search score. */
export function possibleEnding(game: Game, seat: SoloRecord['seat'], ending: SoloRecord['ending']) {
  if (game.status !== 'playing') return game.status === ending;
  if (!game.history.some(h => h.pos.turn === seat)) return false;
  if (ending === 'surrender') return game.pos.turn !== seat &&
    crownOffer(game, { kind:'bot', bot:game.pos.turn, thought:{ score:-YIELD_SCORE } }) !== null;
  return ending === 'resigned' || (ending === 'timeout' && game.pos.turn === seat);
}
