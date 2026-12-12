import { expect, it } from 'vitest';
import { Game } from '../game';
import { savedGame } from '../screen/save';
import { gameConfig } from './game-config';
import { decodeReplayCode, encodeReplayCode, formatTranscript, parseTranscript, replayTranscript } from './transcript';

// The two rows of targets meet at h6. The Beast can stop after any capture.
const fen = '7k/ppppppp1/S6p/2nnbbr1/8/8/8/7K w - - 0 1';
const twelve = 'xa7xb7xc7xd7xe7xf7xg7xh6xg5xf5xe5xd5';
const chain = 'Sa6' + twelve + 'xc5';
const config = gameConfig('play');
const hand = ['Control', 'MirrorB', 'March', 'IceWall'] as const;
// A knight on a6 borrows the chain from the Beast on b6.
const borrowed = { start: fen.replace('S6p', 'NS5p'), rules: config.rules('cards', [null, null], [hand, hand]) };
const cases = [
  { name: '12 captures', start: fen, moves: ['Sa6' + twelve], rules: {} },
  { name: '13 captures', start: fen, moves: [chain], rules: {} },
  { name: 'Ice Wall and 13 captures', start: fen, moves: ['!W:a6', chain],
    rules: config.rules('powers', [{ king: 'Frost', power: 'IceWall' }, null], [[], []]) },
  { name: 'Control and 12 captures', ...borrowed, moves: ['Na6' + twelve + '!O'] },
  { name: 'Mirror copying Control', ...borrowed, moves: ['Na6' + twelve + '!O!Z'] },
];

function sameTurn(live: Game, back: Game) {
  expect(back.history.map(h => h.lan)).toEqual(live.history.map(h => h.lan));
  expect(back.rules).toEqual(live.rules);
  expect(back.pos).toEqual(live.pos);
  expect(back.legal).toEqual(live.legal);
  expect(back.context.positionKey(back.pos)).toBe(live.context.positionKey(live.pos));
  expect(back.context.repetitionIdentity(back.pos)).toBe(live.context.repetitionIdentity(live.pos));
  expect(back.status).toBe(live.status);
}

it.each(cases)('keeps $name across undo, save and both replay formats', ({ start, moves, rules }) => {
  const game = new Game('RNBQKBNR', { ...rules, beastChainMax: 0 });
  game.load(game.context.fromFen(start));
  for (const lan of moves) {
    const choices = game.legal.filter(m => game.context.toLan(game.pos, m) === lan);
    expect(choices, lan).toHaveLength(1);
    game.play(choices[0]);
  }
  const save = JSON.stringify({ back: '', fen: start, moves, rules: game.rules });
  const resumed = savedGame(JSON.parse(save));
  sameTurn(game, resumed);
  expect(resumed.undo()).toBe(true);
  expect(resumed.playLan(moves.slice(-1))).toBe(1);
  sameTurn(game, resumed);
  const decoded = decodeReplayCode(encodeReplayCode(game));
  expect(decoded.moves).toEqual(moves);
  sameTurn(game, replayTranscript(decoded));
  sameTurn(game, replayTranscript(parseTranscript(formatTranscript(game))));
});

it('reads the unstamped 13-capture save, text, data and compact code written before the cap', () => {
  const save = { back: '', fen, moves: [chain] };
  const game = savedGame(save);
  expect(game.history.map(h => h.lan)).toEqual([chain]);
  expect(game.rules).toMatchObject({ beastChains: true, beastChainMax: 0 });
  const { beastChainMax, ...oldRules } = game.rules;
  sameTurn(game, savedGame({ ...save, rules: oldRules }));
  const data = parseTranscript(`[StartFEN "${fen}"]\n\n1. ${chain} *`);
  sameTurn(game, replayTranscript(data));
  sameTurn(game, replayTranscript({ ...data, rules: {} }));
  const legacy = decodeReplayCode('AQAqN2svcHBwcHBwcDEvUzZwLzJubmJicjEvOC84LzgvN0sgdyAtIC0gMCAxAAAAAAEP5wMQ');
  sameTurn(game, replayTranscript(legacy));
  expect(formatTranscript(legacy)).toContain('[Rules "beastChainMax=0"]');
  expect(() => replayTranscript({ ...data, rules: { beastChainMax: 3 } })).toThrow(/not a legal move/);
  expect(savedGame({ ...save, rules: { beastChainMax: 3 } }).history).toHaveLength(0);
});

it.each([3, 5, 0])('stamps the limit %i even when it is the default and no chain was played', limit => {
  const game = new Game('RNBQKBNR', limit === 3 ? {} : { beastChainMax: limit });
  game.load(game.context.fromFen(fen));
  const text = formatTranscript(game), code = encodeReplayCode(game);
  expect(text).toContain(`[Rules "beastChainMax=${limit}"]`);
  expect(Buffer.from(code, 'base64url').toString('ascii')).toContain(`beastChainMax=${limit}`);
  for (const data of [parseTranscript(text), decodeReplayCode(code)]) {
    expect(data.rules.beastChainMax).toBe(limit);
    sameTurn(game, replayTranscript(JSON.parse(JSON.stringify(data))));
  }
});

it('never turns chains back on for an old game with chains disabled', () => {
  const game = savedGame({ back: '', fen, moves: [], rules: { beastChains: false } });
  expect(game.rules).toMatchObject({ beastChains: false, beastChainMax: 0 });
  expect(game.legal.every(move => move.captures.length <= 1)).toBe(true);
  sameTurn(game, replayTranscript(decodeReplayCode(encodeReplayCode(game))));
});

it('rejects oversized non-moves and chains longer than the board', () => {
  for (const token of ['S'.repeat(41), 'Sa6' + 'xa7'.repeat(64)]) {
    expect(() => parseTranscript(`[StartFEN "${fen}"]\n\n1. ${token} *`)).toThrow(/is not a move/);
  }
});

it('checks a long chain against legal moves even when its notation is valid', () => {
  const illegal = chain.replace('xc5', 'xb5');
  const data = parseTranscript(`[StartFEN "${fen}"]\n\n1. ${illegal} *`);
  expect(() => replayTranscript(data)).toThrow(/not a legal move/);
});
