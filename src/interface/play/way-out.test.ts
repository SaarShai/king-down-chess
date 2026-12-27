import { expect, it, vi } from 'vitest';
import { searchOwned } from '../../ai/search';
import { Game } from '../../game';
import { DEFAULT_RULES, POWERS_BALANCED, type Rules } from '../../rules/rules';
import { beginBot } from './bot-switch';
import { costlyTurn, reviewLoss } from './turning-point';
import type { Think } from './turning-point/moment';
import { wayOut, type RestartAsk } from './way-out';

const WHITE: RestartAsk = { kind: 'bot', player: 0 };
const FEN = 'r3q1k1/pp3ppp/3a4/8/8/8/PP3PPP/RA1Q2K1 w - - 0 1';
const MOVES = 'h2-h3 h7-h6 g2-g3 g7-g6 Qd1-d4 Ad6*d4 g3-g4 Kg8-g7';
function match(fen = FEN, line = MOVES, kings: Rules['kings'] = [null, null]) {
  const game = new Game('RNBQKBNR', { ...DEFAULT_RULES, ...POWERS_BALANCED, kings, hands: [[], []] });
  game.load(game.context.fromFen(fen));
  const moves = line.split(' ').filter(Boolean);
  expect(game.playLan(moves)).toBe(moves.length);
  return game;
}

// Search scores are for the side to move. Return legal alternatives, with the last fair turn at 'from'.
function scores(game: Game, from: number, better = 0, played = -900): Think {
  return async (pos, opts) => {
    const at = opts.history!.length;
    expect(pos).toBe(game.positionAfter(at));
    expect(opts.historyIds).toEqual(game.history.slice(0, at).map(h => game.context.repetitionIdentity(h.pos)));
    const move = game.context.legalMoves(pos).find(m => game.context.makeMove(pos, m).turn !== pos.turn && game.context.toLan(pos, m) !== game.history[at]?.lan)!;
    const score = pos.turn !== game.history[from].pos.turn ? -played : at > from ? -900 : better;
    return { move, score, depth: opts.maxDepth!, nodes: 1 };
  };
}

it('finds the last real chance with the search, before the shot, without changing the game', async () => {
  const game = match(), owner = {}, before = structuredClone([game.history, game.pos, game.status]);
  const answer = await wayOut(game, WHITE, async (pos, opts) => searchOwned(owner, game.rules, pos, opts));
  expect(answer).toEqual({ from: 4, step: 4, move: 3, line: 'You left your Queen open to capture on d4.' });
  expect([game.history, game.pos, game.status]).toEqual(before);
  expect(game.positionAfter(answer!.from).turn).toBe(0);
});

it('checks two consecutive starts of the player’s turn, never the Bot turn or a single capture', async () => {
  const game = match(FEN, MOVES.split(' ').slice(0, 6).join(' ')), think = vi.fn(scores(game, 4));
  expect(await wayOut(game, WHITE, think)).toBeNull();
  expect(game.playLan(['g3-g4'])).toBe(1);
  expect(await wayOut(game, WHITE, think)).toBeNull();
  expect(think).not.toHaveBeenCalled();
  expect(game.playLan(['Kg8-g7'])).toBe(1);
  expect(await wayOut(game, WHITE, think)).toMatchObject({ from: 4, move: 3 });
  expect(think.mock.calls.map(([, opts]) => opts.history!.length)).toEqual([8, 6, 4, 5]);
});

it('never asks about a friend, other modes, an already offered save or a Bot concession', async () => {
  const game = match(), think = vi.fn(scores(game, 4));
  for (const kind of ['person', 'gauntlet', 'exercise', 'puzzle', 'battle'] as const)
    expect(await wayOut(game, { ...WHITE, kind }, think)).toBeNull();
  expect(await wayOut(game, { ...WHITE, offered: true }, think)).toBeNull();
  expect(await wayOut(game, { ...WHITE, resigned: 1 }, think)).toBeNull();
  beginBot(game, true);
  expect(await wayOut(game, WHITE, think)).toBeNull();
  expect(think).not.toHaveBeenCalled();
});

it('does not offer twice, even across two simultaneous calls, undo or the result', async () => {
  const game = match(), think = vi.fn(scores(game, 4));
  const first = wayOut(game, WHITE, think);
  expect(await wayOut(game, WHITE, think)).toBeNull();
  expect(await first).toMatchObject({ from: 4 });
  expect(await wayOut(game, { ...WHITE, resigned: 0 }, think)).toBeNull();
  game.undo(); game.playLan(['Kg8-g7']);
  expect(await wayOut(game, WHITE, think)).toBeNull();
  game.load(game.context.fromFen(FEN)); game.playLan(MOVES.split(' '));
  expect(await wayOut(game, WHITE, think)).toMatchObject({ from: 4 });
});

it('stays quiet when there is still a chance now, the turn was fair afterwards or the evidence is incomplete', async () => {
  const game = match(), think = scores(game, 4);
  expect(await wayOut(game, WHITE, async (p, o) => ({ ...await think(p, o), score: 0 }))).toBeNull();
  expect(await wayOut(game, WHITE, scores(game, 4, 0, -100))).toBeNull();
  expect(await wayOut(game, WHITE, scores(game, 4, -110))).toBeNull();
  expect(await wayOut(game, WHITE, async (p, o) => ({ ...await think(p, o), incomplete: p === game.positionAfter(6) }))).toBeNull();
  expect(await wayOut(game, WHITE, scores(game, 4, -100, -110))).toMatchObject({ from: 4 });
});

it('discards stale analysis and does not spend the offer when the position changes', async () => {
  const game = match(), think = scores(game, 4);
  const first = wayOut(game, WHITE, think);
  game.undo();
  expect(await first).toBeNull();
  game.playLan(['Kg8-g7']);
  expect(await wayOut(game, WHITE, think)).toMatchObject({ from: 4 });
});

it('counts the steps of a held turn together and starts before the power', async () => {
  const game = match(FEN, 'h2-h3 h7-h6 !F:h6 Qd1-d4 Ad6*d4 g2-g3 g7-g6', [{ king: 'Frost', power: 'Freeze' }, null]);
  const think = vi.fn(scores(game, 2));
  expect(await wayOut(game, WHITE, think)).toEqual({ from: 2, step: 2, move: 2, line: 'You left your Queen open to capture on d4.' });
  expect(think.mock.calls.at(-1)![1]).toMatchObject({ maxDepth: 3, powerPlies: 0 });
});

it('works for Black and uses the number of the move being retried', async () => {
  const game = match('ra1q2k1/pp3ppp/8/8/8/3A4/PP3PPP/R3Q1K1 w - - 0 1', 'h2-h3 Qd8-d5 Ad3*d5 h7-h6 Kg1-h2');
  expect(await wayOut(game, { kind: 'bot', player: 1 }, scores(game, 1))).toEqual({
    from: 1, step: 1, move: 1, line: 'You left your Queen open to capture on d5.',
  });
});

it('allows a confirmed loss without a material signal, never the winner or a draw', async () => {
  const game = match('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1', 'f2-f3 e7-e5 g2-g4 Qd8-h4');
  expect(game.status).toBe('checkmate');
  const think = vi.fn<Think>(async (pos, opts) => {
    const result = await scores(game, 2, 0, -99_999)(pos, opts);
    return pos.turn === 1 ? { ...result, move: game.history[3].move } : result;
  });
  expect(await wayOut(game, { kind: 'bot', player: 1 }, think)).toBeNull();
  const drawn = match('7k/8/8/8/8/8/8/K7 w - - 0 1', '');
  expect(await wayOut(drawn, WHITE, think)).toBeNull();
  expect(think).not.toHaveBeenCalled();
  expect(await wayOut(game, WHITE, think)).toEqual({ from: 2, step: 2, move: 2, line: 'You left your King open to checkmate.' });
});

it('does not call a distant search score a proven checkmate', async () => {
  const game = match();
  expect(await wayOut(game, WHITE, scores(game, 4, 99_995, -99_995))).toMatchObject({
    line: 'You left your Queen open to capture on d4.',
  });
});

it('uses rounded points at the boundary and allows the first move as a restart', async () => {
  const line = 'Qd1-d4 Ad6*d4 g2-g3 h7-h6';
  // After losing the Queen, the extra Archer leaves a 594-point deficit. An extra Rook leaves only 484.
  const six = match(FEN.replace('RA1Q', 'RAAQ'), line);
  const five = match(FEN.replace('RA1Q', 'RARQ'), line);
  expect(await wayOut(six, WHITE, scores(six, 0))).toMatchObject({ from: 0, move: 1 });
  const think = vi.fn(scores(five, 0));
  expect(await wayOut(five, WHITE, think)).toBeNull();
  expect(think).not.toHaveBeenCalled();
});

it('keeps the start of the turn when only the move after a free mark went wrong', async () => {
  const game = match(FEN, 'h2-h3 h7-h6 !F:h6 Qd1-d4 Ad6*d4 g2-g3 g7-g6', [{ king: 'Frost', power: 'Freeze' }, null]);
  const base = scores(game, 3), think = vi.fn<Think>(async (p, o) => {
    const result = await base(p, o);
    return p === game.history[2].pos ? { ...result, move: game.history[2].move } : result;
  });
  expect(await wayOut(game, WHITE, think)).toMatchObject({ from: 2, step: 3, move: 2, line: 'You left your Queen open to capture on d4.' });
  expect(think.mock.calls.at(-2)![1]).toMatchObject({ maxDepth: 4, powerPlies: 1 });
});

it('reports a missed capture when a different move would still lose the Queen', async () => {
  // The Archer shoots diagonally, leaving the d-file open for both Queens.
  const game = match('r2q2k1/pp3ppp/5a2/8/8/8/PP3PPP/RA1Q2K1 w - - 0 1', MOVES.replace('Ad6', 'Af6'));
  const before = game.history[4].pos;
  const capture = game.context.legalMoves(before).find(m => game.context.toLan(before, m) === 'Qd1xd8');
  expect(capture).toBeDefined();
  const base = scores(game, 4);
  const result = await wayOut(game, WHITE, async (p, o) => {
    const row = await base(p, o);
    return p === before ? { ...row, move: capture! } : row;
  });
  expect(result?.line).toBe('You missed a chance to capture the Queen on d8.');
});

it('lets the player capture back immediately, even when the search dislikes the position', async () => {
  // Black ignores the attack on the Queen. White can level the material on the very next move.
  const game = match('4k3/8/3n4/3Q4/6q1/8/8/4KB2 w - - 0 1', 'Qd5-b5 Nd6xb5 Bf1-h3 Nb5-d4');
  expect(game.legal.some(m => game.context.toLan(game.pos, m) === 'Bh3xg4')).toBe(true);
  const think = vi.fn(scores(game, 0));
  expect(await wayOut(game, WHITE, think)).toBeNull();
  expect(think).not.toHaveBeenCalled();
});

it('opens the result at the end of the mistaken turn and retries before the free power', async () => {
  const game = match(FEN, 'h2-h3 h7-h6 !F:h6 Qd1-d4 Ad6*d4 g2-g3 g7-g6', [{ king: 'Frost', power: 'Freeze' }, null]);
  const base = scores(game, 3), live = () => true;
  const think = vi.fn<Think>(async (position, options) => {
    const result = await base(position, options);
    return position === game.history[2].pos ? { ...result, move: game.history[2].move } : result;
  });
  expect(await reviewLoss(game, 0, think, live)).toBeNull();
  expect(await reviewLoss(game, 0, think, live, 1)).toBeNull();
  expect(think).not.toHaveBeenCalled();
  const find = vi.fn(() => reviewLoss(game, 0, think, live, 0));
  const turn = await costlyTurn(game, 0, live, { find });
  expect(turn).toEqual({ stop: 4, moves: ['h2-h3', 'h7-h6'], line: 'You left your Queen open to capture on d4.' });
  expect(await costlyTurn(game, 0, live, { find })).toBe(turn);
  expect(find).toHaveBeenCalledOnce();
});
