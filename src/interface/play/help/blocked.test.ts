import { expect, it } from 'vitest';
import { Game } from '../../../game';
import { A, B, G, K, KINGS, L, M, N, O, P, Q, R, S, colorOf, parseSq, typeOf, type PowerName } from '../../../rules/engine';
import { POWERS_BALANCED, type KingName, type KingChoice } from '../../../rules/rules';
import { randomBackRank } from '../../../rules/setup';
import { armKey, DraftTurn } from '../turn';
import { blockedReason } from './reasons';

const draftOf = (fen: string, kings: [KingChoice | null, KingChoice | null] = [null, null], marks?: [undefined, { sq: number }]) => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings });
  const pos = game.context.fromFen(fen);
  game.load(marks ? { ...pos, marks } : pos);
  return new DraftTurn(game);
};

it.each([
  ['Pawn', '7k/8/8/8/8/3p4/3P4/K7 w - - 0 1', 'd2', 'A piece blocks this pawn, and it has nothing to capture.'],
  ['Knight', '7k/8/8/8/8/P1P5/3P4/1NK5 w - - 0 1', 'b1', 'Every square it can jump to is blocked.'],
  ['Bishop', '7k/8/8/8/8/8/P1P5/1B1K4 w - - 0 1', 'b1', 'Pieces block every diagonal.'],
  ['Rook', '7k/8/8/8/8/8/P7/RK6 w - - 0 1', 'a1', 'Its row and column are blocked.'],
  ['Queen', '7k/8/8/8/8/8/PP6/QK6 w - - 0 1', 'a1', 'Pieces block it on every side.'],
  ['King', '7k/8/8/8/8/8/PP6/KN6 w - - 0 1', 'a1', 'Every square around it is blocked.'],
  ['Archer', '7k/8/8/8/8/8/PP6/AK6 w - - 0 1', 'a1', 'No empty square beside it, and no enemy in shooting range.'],
  ['Archer, a Guard in range', '7k/8/8/8/8/g7/PP6/AK6 w - - 0 1', 'a1', 'No empty square beside it, and no enemy it can shoot.'],
  ['Beast', '7k/8/8/8/8/8/PP6/SK6 w - - 0 1', 'a1', 'No empty square beside it, and no enemy it can capture.'],
  ['Guard', '7k/8/8/8/8/8/PP6/GK6 w - - 0 1', 'a1', 'No empty square beside it. A Guard never captures.'],
  ['Maester', '7k/8/8/8/8/8/ggK5/Mg6 w - - 0 1', 'a1', 'No empty square beside it, and nothing to capture or swap with.'],
  ['Ogre', '7k/8/8/8/P7/P1P5/PP6/OKN5 w - - 0 1', 'a1', 'No empty square beside it, and nothing it can capture or push.'],
  ['Paladin', '7k/8/8/8/8/2g5/gP6/LKg5 w - - 0 1', 'a1', 'No empty square it can reach, and no enemy it can capture.'],
  ['a pinned Knight', '1r5k/8/8/8/8/8/1N6/1K6 w - - 0 1', 'b2', 'If it moves, your king is in check.'],
  ['a King with attacked squares only', '7k/8/8/8/8/1q6/7P/K7 w - - 0 1', 'a1', 'Every move puts it under attack.'],
  ['a Knight that cannot stop the check', '1r5k/8/8/8/8/8/7N/1K6 w - - 0 1', 'h2', 'Your king is in check. This knight cannot stop the check.'],
])('names the real cause for %s', (_name, fen, square, reason) => {
  const draft = draftOf(fen), at = parseSq(square);
  expect(draft.options(at)).toEqual([]);
  expect(blockedReason(draft, at)).toBe(reason);
});
it.each([
  ['Flight', '4r2k/8/8/P7/RP6/P7/8/4K3 w - - 0 1', 'a4', 'Leap', 'Choose a move that keeps your king safe.'],
  ['no power', '4r2k/8/8/P7/RP6/P7/8/4K3 w - - 0 1', 'a4', null, 'Your king is in check. This rook cannot stop the check.'],
] as const)('says that a piece cannot stop the check only when no legal move of it does: %s', (_name, fen, square, power, reason) => {
  const at = parseSq(square);
  const king = power && Object.entries(KINGS).flatMap(([king, powers]) => powers.map(power => ({ king, power }) as KingChoice))
    .find(choice => draftOf(fen, [choice, null]).legal.some(move => move.from === at && armKey(move)));
  if (power) expect(king).toBeTruthy();
  const draft = draftOf(fen, [king || null, null]);
  expect(draft.options(at)).toEqual([]);
  expect(draft.legal.some(move => move.from === at)).toBe(!!power);
  expect(blockedReason(draft, at)).toBe(reason);
});
it('follows the pawn rule of the king in play', () => {
  const dark: [KingChoice, null] = [{ king: 'Shadow', power: 'Darkness' }, null];
  const shut = draftOf('7k/8/8/8/8/2PPP3/3P4/K7 w - - 0 1', dark), at = parseSq('d2');
  expect(shut.options(at)).toEqual([]);
  expect(blockedReason(shut, at)).toBe('Pieces block this pawn, and it has nothing to capture.');
});
it('a frozen piece says so before any other cause', () => {
  const at = parseSq('b1'), draft = draftOf('7k/7p/8/8/8/8/8/KN6 w - - 0 1', [null, { king: 'Frost', power: 'Freeze' }], [undefined, { sq: at }]);
  expect(draft.options(at)).toEqual([]);
  expect(blockedReason(draft, at)).toBe('Frozen for this turn.');
});
it('blames no neighbour while a Haste move limits the turn to one piece', () => {
  const draft = draftOf('7k/7p/8/8/8/6N1/pp6/Mp5K w - - 0 1', [{ king: 'Flame', power: 'Haste' }, null]), at = parseSq('a1');
  expect(draft.options(at).length).toBeGreaterThan(0);
  draft.arm('haste'); draft.stage(draft.at(parseSq('g3'), parseSq('e4'))[0]);
  expect(draft.options(at)).toEqual([]);
  expect(blockedReason(draft, at)).toBe('Only the piece that just moved can move again.');
});
it('every line stays true on the board, for each piece type and power, in random games', () => {
  let seed = 7; const rng = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const picks = (Object.entries(KINGS) as [KingName, readonly PowerName[]][]).flatMap(([king, powers]) => powers.map(power => ({ king, power }) as KingChoice));
  const seen = new Set<number>(), said = new Map<string, number>();
  for (let round = 0; round < 48; round++) {
    const game = new Game(randomBackRank(rng), { ...POWERS_BALANCED, kings: [picks[round % 12], picks[(round * 5 + 3) % 12]] });
    for (let ply = 0; ply < 40 && game.status === 'playing'; ply++) {
      const draft = new DraftTurn(game), { board, turn } = draft.now, context = game.context;
      board.forEach((code, at) => {
        if (!code || colorOf(code) !== turn || draft.options(at).length) return;
        const line = blockedReason(draft, at), type = typeOf(code), where = `${line} (${type} on ${at})`;
        seen.add(type); said.set(line, (said.get(line) ?? 0) + 1);
        const near = [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => [at % 8 + dx, (at >> 3) + dy])).filter(([x, y]) => x >= 0 && x < 8 && y >= 0 && y < 8).map(([x, y]) => x + y * 8);
        if (/beside it|around it|on every side/.test(line)) expect(near.every(sq => board[sq]), where).toBe(true);
        if (/in shooting range/.test(line)) {
          const ahead = turn ? -2 : 2;
          for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, ahead], [-2, ahead]]) {
            const x = at % 8 + dx, y = (at >> 3) + dy, there = x >= 0 && x < 8 && y >= 0 && y < 8 ? board[x + y * 8] : 0;
            expect(!there || colorOf(there) === turn, where).toBe(true);
          }
        }
        // A power or a card can move the piece out of the check. The line then does not rule the piece out.
        const helps = draft.legal.some(move => !move.pass && (move.from === at || move.swap && move.to === at));
        const checked = context.inCheck(draft.now) && line !== 'Frozen for this turn.';
        expect(/^Your king (is in check|has no safe square)\./.test(line), where).toBe(checked && !helps);
        expect(line === 'Choose a move that keeps your king safe.', where).toBe(checked && helps);
        const own = context.pseudoMoves(draft.now).filter(move => move.from === at && !move.pass && !armKey(move));
        if (/puts|^If it moves/.test(line)) expect(own.length, where).toBeGreaterThan(0);
        else if (!/check|king safe|Frozen|legal move|just moved/.test(line)) expect(own, where).toEqual([]);
      });
      const legal = game.legal; game.play(legal[Math.floor(rng() * legal.length)]);
    }
  }
  expect([...seen].sort((a, b) => a - b)).toEqual([P, N, B, R, Q, K, A, S, G, M, O, L].sort((a, b) => a - b));
  // The general line is a last resort, not the usual answer.
  const all = [...said.values()].reduce((a, b) => a + b, 0);
  expect((said.get('It has no legal move in this position.') ?? 0) / all).toBeLessThan(.02);
}, 60_000);
