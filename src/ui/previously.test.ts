import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectLinks, gameUrl } from '../screen/links';
import { matchPromotions, POWER_READINGS, readingOf, TODAYS_READING } from '../rules/readings';
import { parseKings, RULES_2017, RULES_2021 } from '../rules/rules';
import { Game } from '../game';
import type { BoardView } from '../render/PaintedView';
import { connectPreviously } from './previously';

afterEach(() => vi.unstubAllGlobals());

describe('game-link loading', () => {
  const kings = parseKings('shadow:deathtouch,none');
  const fen = '7k/7p/4r3/8/4K3/8/7P/8 w - - 0 1';
  function reopen(params: URLSearchParams, game: Game): void {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    connectPreviously({} as HTMLButtonElement, {
      game: () => game, view: {} as BoardView, generation: () => 0, navigation: () => 0,
      motion: () => false, blocked: () => false, show: vi.fn(), refresh: vi.fn(),
    }).load(params, 0);
    expect(alert).not.toHaveBeenCalled();
  }

  it('replays a launch Death Touch capture from an unversioned link', () => {
    const game = new Game(undefined, { ...POWER_READINGS.near, kings });
    reopen(new URLSearchParams({ kings: 'shadow:deathtouch,none', fen, moves: 'Ke4*e6' }), game);
    expect(readingOf(game.rules)).toBe('wall');
    expect(game.history.map(h => h.lan)).toEqual(['Ke4*e6']);
    expect(game.pos.turn).toBe(1);
  });

  it('keeps the launch reading even before the first move', () => {
    const game = new Game(undefined, { ...POWER_READINGS.near, kings });
    reopen(new URLSearchParams({ kings: 'shadow:deathtouch,none', army: 'ALOGKMSR', moves: '', promotion: 'lineup' }), game);
    expect(readingOf(game.rules)).toBe('wall');
    expect(game.rules.promotionSet).toBe('lineup:ALOGKMSR:ALOGKMSR');
  });

  it('exports the current reading and restores it over an older board', () => {
    vi.stubGlobal('location', { origin: 'https://example.org', pathname: '/index.html' });
    const game = new Game(undefined, { ...POWER_READINGS[TODAYS_READING], kings });
    game.load(game.context.fromFen(fen));
    const link = connectLinks({ game: () => game, turnStart: () => 0, blocked: () => false }).gameLink();
    const params = new URL(link).searchParams;
    expect(params.get('rules')).toBe(TODAYS_READING);
    const restored = new Game(undefined, { ...POWER_READINGS.wall, kings });
    reopen(params, restored);
    expect(restored.rules).toEqual(game.rules);
    expect(restored.playLan(['Ke4*e6'])).toBe(0);
  });

  it.each([['2017', RULES_2017], ['2021', RULES_2021], ...Object.entries(POWER_READINGS)] as const)(
    'respects the explicit %s preset', (name, preset) => {
      const game = new Game(undefined, { ...POWER_READINGS.near, kings });
      reopen(new URLSearchParams({ rules: name, kings: 'shadow:deathtouch,none', fen, moves: '' }), game);
      expect(game.rules).toEqual(new Game(undefined, { ...preset, kings }).rules);
    });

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
