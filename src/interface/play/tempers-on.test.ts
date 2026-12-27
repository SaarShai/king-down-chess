import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { legalBotMove } from '../../ai/bot-policy';
import { useBrowserNet } from '../../ai/browser-net';
import { captureEvalState, setEvalParams } from '../../ai/eval';
import { searchOwned } from '../../ai/search';
import { Game } from '../../game';
import { KINGS, type KingName, type Rules } from '../../rules/rules';
import { gameBotOptions as plain } from './bot-match';
import { beginBot, botOf, keepBot } from './bot-switch';
import { battleGame } from './first/battle';
import { rulesOf, snapshot } from './saved';
import { DraftTurn } from './turn';
import { gameBotOptions, nextStyle, playsOwnStyle } from './tempers-on';

afterEach(() => { vi.unstubAllGlobals(); });

const full = (black: Rules['kings'][1]) => {
  const game = new Game('RNBQKBNR', rulesOf('powers', [{ king: 'Spirit', power: 'Mercy' }, black], [[], []]));
  beginBot(game, false);
  game.play(game.legal.find(m => m.from === 12 && m.to === 28)!);
  return game;
};

it('keeps the match choice after a save and ignores the old address on every level', () => {
  const game = full({ king: 'Shadow', power: 'Darkness' });
  const saved = snapshot(new DraftTurn(game)).bot;
  expect(saved).toContain('styles');
  for (const search of ['', '?tempers=0', '?tempers=1']) {
    vi.stubGlobal('location', { search });
    for (const skill of ['casual', 'club'] as const) {
      for (const old of [undefined, ['easy'], ['unknown']]) {
        keepBot(game, old);
        expect(gameBotOptions(game, skill)).toEqual(plain(game, skill));
      }
      keepBot(game, saved);
      const plan = plain(game, skill);
      expect(gameBotOptions(game, skill)).toEqual({ ...plan, candidates: { ...plan.candidates, temper: true } });
    }
  }
});

it('leaves every Friendly and every unqualified power to the ordinary Bot', () => {
  for (const king of Object.keys(KINGS) as KingName[]) for (const power of KINGS[king]) {
    const game = full({ king, power });
    expect(botOf(game)).toContain('styles');
    for (let i = 0; i < 12 && game.status === 'playing'; i++) {
      expect(gameBotOptions(game, 'beginner')).toEqual(plain(game, 'beginner'));
      const side = game.rules.kings[game.pos.turn]!;
      if (side.power !== 'Darkness') {
        for (const skill of ['casual', 'club'] as const) expect(gameBotOptions(game, skill)).toEqual(plain(game, skill));
      }
      game.play(game.legal[i * 7 % game.legal.length]);
    }
  }
});

it('describes the selected Bot in a new match only when the power and level have a style', () => {
  const game = full({ king: 'Shadow', power: 'Darkness' });
  for (const skill of ['beginner', 'casual', 'club'] as const) {
    expect(nextStyle(game, skill, 0)).toBeUndefined();
    expect(nextStyle(game, skill, 1)).toBe(skill === 'beginner' ? undefined : 'Their pawns slip in front of your pieces.');
    expect(playsOwnStyle(game, skill, 1)).toBe(!!nextStyle(game, skill, 1));
  }
  keepBot(game, ['easy']);
  expect(playsOwnStyle(game, 'casual', 1)).toBe(false);
  expect(nextStyle(game, 'casual', 1)).toBeTruthy();
  expect(nextStyle(full({ king: 'Shadow', power: 'DeathTouch' }), 'club', 1)).toBeUndefined();
  const mismatched = full({ king: 'Spirit', power: 'Darkness' });
  expect(nextStyle(mismatched, 'club', 1)).toBeUndefined();
  expect(gameBotOptions(mismatched, 'club')).toEqual(plain(mismatched, 'club'));
});

it('opens Focused with diagonal pawn moves for Darkness, and still sees an immediate capture', () => {
  const before = captureEvalState();
  onTestFinished(() => { setEvalParams(before); });
  useBrowserNet();
  // Queen lineups from the Focused final. Fixed work, as in the original matches.
  for (const [lineup, expected] of [['RSMQBBKL', 'b2-a3'], ['ABORKGQM', 'd2-e3'], ['RMBQASKG', 'f2-g3'], ['QONLNRKG', 'Ld1xd7']]) {
    const game = new Game(lineup, rulesOf('powers', [{ king: 'Shadow', power: 'Darkness' }, { king: 'Flame', power: 'Strike' }], [[], []]));
    beginBot(game, false);
    const { timeMs: _time, ...plan } = gameBotOptions(game, 'casual');
    const result = searchOwned({}, game.rules, game.pos, { ...plan, workClock: true });
    expect(game.context.toLan(game.pos, legalBotMove(game, result.move)!)).toBe(expected);
  }
});

it('leaves plain matches, the Gauntlet and both old and new battles alone', () => {
  const boss = { archetype: 'flame-champion', salt: 'x', king: 'Flame' } as const;
  const game = full({ king: 'Shadow', power: 'Darkness' });
  expect(gameBotOptions(game, 'casual', undefined, boss)).toEqual(plain(game, 'casual', undefined, boss));
  const cards = new Game('RNBQKBNR', rulesOf('both', game.rules.kings, [['Strike'], ['Freeze']]));
  expect(nextStyle(cards, 'casual', 1)).toBeUndefined();
  beginBot(cards, false);
  cards.play(cards.legal.find(m => !m.power)!);
  for (const skill of ['casual', 'club'] as const) expect(gameBotOptions(cards, skill)).toEqual(plain(cards, skill));
  const pieces = new Game('RNBQKBNR', { kings: [null, null] });
  beginBot(pieces, false);
  for (let i = 0; i < 2; i++) {
    expect(gameBotOptions(pieces, 'casual')).toEqual(plain(pieces, 'casual'));
    pieces.play(pieces.legal[0]);
  }
  for (const old of [false, true]) {
    const battle = battleGame();
    if (!old) beginBot(battle, true);
    let chosen = 0;
    for (let i = 0; i < 16 && battle.status === 'playing'; i++) {
      const own = plain(battle, 'beginner');
      chosen += +!!own.candidates;
      expect(gameBotOptions(battle, 'beginner')).toEqual(own);
      battle.play(battle.legal[i * 7 % battle.legal.length]);
    }
    expect(chosen).toBeGreaterThan(0);
  }
});
