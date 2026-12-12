import type { Game } from '../../src/game';
import { toLegacyReplayFen } from '../../src/rules/setup';

/** Independently add or remove just the unlimited rule on a v1 fixture, keeping every recorded move index. */
function rewriteStamp(code: string, game: Game, remove: boolean): string {
  const bytes = Buffer.from(code, 'base64url').subarray(0, -3);
  let at = 2;
  const size = () => {
    const first = bytes[at++];
    return first < 128 ? first : (first & 127) + 128 * bytes[at++];
  };
  const start = size();
  at += start + 2;
  for (let i = 0; i < (bytes[1] & 4 ? 4 : 2); i++) {
    const cards = size();
    at += cards;
  }
  const head = bytes.subarray(0, at), old = bytes[1] & 2 ? size() : 0;
  const text = bytes.subarray(at, at + old).toString();
  const rules = Buffer.from(remove ? text.replace(/^beastChainMax=0( |$)/, '') : `beastChainMax=0${old ? ' ' + text : ''}`);
  const n = rules.length;
  if (n) head[1] |= 2;
  else head[1] &= ~2;
  const length = Buffer.from(!n ? [] : n < 128 ? [n] : [128 | (n & 127), n >> 7]);
  const body = Buffer.concat([head, length, rules, bytes.subarray(at + old)]);
  let h = 0x811c9dc5;
  for (const b of Buffer.concat([body, Buffer.from(toLegacyReplayFen(game.pos))])) h = Math.imul(h ^ b, 0x01000193);
  return Buffer.concat([body, Buffer.from([h >>> 16, h >>> 8, h])]).toString('base64url');
}

export const stampedReplay = (code: string, game: Game): string => rewriteStamp(code, game, false);
export const unstampedReplay = (code: string, game: Game): string => rewriteStamp(code, game, true);
