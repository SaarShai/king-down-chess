import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameUrl } from '../screen/links';
import { matchPromotions } from '../rules/readings';
import { Game } from '../game';
import type { BoardView } from '../render/PaintedView';
import { connectPreviously } from './previously';

afterEach(() => vi.unstubAllGlobals());

describe('game-link loading', () => {
  it.each(['standard', 'lineup'] as const)('reopens a %s link on top of the opposite reading', reading => {
    const army = 'ALOGKMSR', game = new Game(army, matchPromotions({ backRank: army }, reading === 'lineup' ? 'standard' : 'lineup'));
    const moves = ['a2-a4', 'b7-b5', 'a4xb5', 'a7-a6', 'b5xa6', 'c7-c6', 'a6-a7', 'd7-d6'];
    const set = matchPromotions({ backRank: army }, reading).promotionSet ?? 'standard';
    const link = gameUrl({ origin: 'https://example.org', pathname: '/' }, null, game.rules.kings, { army }, moves, undefined, set);
    const previously = connectPreviously({} as HTMLButtonElement, {
      game: () => game, view: {} as BoardView, generation: () => 0, navigation: () => 0,
      motion: () => false, blocked: () => false, show: vi.fn(), refresh: vi.fn(),
    });
    previously.load(new URL(link).searchParams, 0);
    expect(game.rules.promotionSet).toBe(set);
    expect(game.playLan([reading === 'lineup' ? 'a7xb8=Q' : 'a7xb8=O'])).toBe(0);
    expect(game.playLan([reading === 'lineup' ? 'a7xb8=O' : 'a7xb8=Q'])).toBe(1);
  });

  it.each([false, true])('keeps a Haste draw without a pass (extra move: %s)', extra => {
    const game = new Game(undefined, { kings: [{ king: 'Flame', power: 'Haste' }, null] });
    const fen = '7k/p7/8/8/8/8/8/R5K1 w - - 99 1';
    const ended = new Game(undefined, game.rules);
    ended.load(ended.context.fromFen(fen));
    expect(ended.playLan(['Ra1-a4!H'])).toBe(1);
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    const previously = connectPreviously({} as HTMLButtonElement, {
      game: () => game, view: {} as BoardView, generation: () => 0, navigation: () => 0,
      motion: () => false, blocked: () => false, show: vi.fn(), refresh: vi.fn(),
    });
    previously.load(new URLSearchParams({ fen, moves: extra ? 'Ra1-a4!H_Ra4-a5' : 'Ra1-a4!H' }), 0);
    expect(game.history.map(h => h.lan)).toEqual(['Ra1-a4!H']);
    expect(game.pos).toEqual(ended.pos);
    expect(game.pos).toMatchObject({ turn: 0, halfmove: 100 });
    expect(game.status).toBe('draw50');
    if (extra) expect(alert).toHaveBeenCalledWith('Part of this game link could not be read; the game stops before that move.');
    else expect(alert).not.toHaveBeenCalled();
  });
});
