/**
 * Golden replay codes and KDGN texts: the encoder adds only the explicit unlimited rule to each fixed game, and
 * each original code and text reads back to the same game. A change of the encoder output on the paths these 15 games
 * use fails here. They hold no finished game, no resignation, no '#k' token and no design rule.
 * The file holds the encoder output of commit 68cbb0b48, before the rule set base changed. Never write it again
 * to make this test pass: a format change on purpose needs a new KDGN version.
 */
import { describe, expect, it } from 'vitest';
import { stampedReplay } from '../../tools/fixtures/stamped-replay';
import { Game } from '../game';
import type { Rules } from './rules';
import { toFen } from './setup';
import { decodeReplayCode, encodeReplayCode, formatTranscript, parseTranscript, replayTranscript } from './transcript';
import golden from './transcript.golden.json';

interface Golden { name: string; rules: Partial<Rules>; back?: string; fen?: string; moves: string[]; code: string; text: string }

describe('KDGN golden codes and texts', () => {
  it.each((golden as Golden[]).map(g => [g.name, g] as const))('%s', (_name, g) => {
    const game = new Game(g.back ?? 'RNBQKBNR', { beastChainMax: 0, ...g.rules });
    if (g.fen) game.load(game.context.fromFen(g.fen));
    expect(game.playLan(g.moves)).toBe(g.moves.length);
    expect(encodeReplayCode(game)).toBe(stampedReplay(g.code, game));
    const stamped = g.text.includes('[Rules "') ? g.text.replace('[Rules "', '[Rules "beastChainMax=0 ')
      : g.text.replace(/\[(BackRank|StartFEN) /, '[Rules "beastChainMax=0"]\n$&');
    expect(formatTranscript(game)).toBe(stamped);
    for (const back of [replayTranscript(decodeReplayCode(g.code)), replayTranscript(parseTranscript(g.text))]) {
      expect(back.history.map(h => h.lan)).toEqual(g.moves);
      expect(toFen(back.pos)).toBe(toFen(game.pos));
      expect(back.rules).toEqual(game.rules);
    }
  });
});
