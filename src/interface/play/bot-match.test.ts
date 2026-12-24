import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameBotOptions as levelOptions } from '../../ai/bot-policy';
import { materialLead } from '../../ai/bot-sight';
import { FIRST_DEAL } from '../../first-deal';
import { Game } from '../../game';
import { mulberry32 } from '../../gauntlet/rng';
import { TAG_POWER } from '../../rules/engine';
import type { Rules } from '../../rules/rules';
import { gameJSON, type Save } from '../../screen/save';
import { gameBotOptions, BATTLE_BOT, EASY_AWAY, HELD } from './bot-match';
import { BATTLE_NOW, MATCH_NOW, beginBot, botOf, keepBot } from './bot-switch';
import { BATTLES, FIRST_BATTLE, battleGame } from './first/battle';
import { readStored, rulesOf, SaveWriter, snapshot, type Prefs } from './saved';
import { DraftTurn } from './turn';

const store = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
};
beforeEach(() => { vi.stubGlobal('localStorage', store()); });
afterEach(() => { vi.unstubAllGlobals(); });
const prefs: Prefs = { skill: 'beginner', coords: true, sound: true, pace: 'normal' };
const match = (rules: Partial<Rules> = rulesOf('pieces', [null, null], [[], []])) => new Game(FIRST_DEAL, rules);
/** Any play will do: a fixed roll picks each move. `each` sees every position with the Bot, Black, to move. */
function walk(game: Game, seed: number, each: (game: Game) => void, plies = 60) {
  const random = mulberry32(seed);
  while (game.status === 'playing' && game.history.length < plies) {
    if (game.pos.turn === 1) each(game);
    game.play(game.legal[Math.floor(random() * game.legal.length)]);
  }
  return game;
}

describe('the switches of a match', () => {
  it('leaves a match from before them as it was: every reply has the options of its level', () => {
    for (const [start, seed] of [[battleGame, 1], [match, 2]] as const) walk(start(), seed, game => {
      expect(botOf(game)).toEqual([]);
      expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner'));
    });
  });
  it('never touches Focused, Fierce or the Gauntlet', () => {
    const boss = { archetype: 'border-patrol', salt: ['test', 1] } as const;
    for (const battle of [true, false]) walk(match(), 4, game => {
      beginBot(game, battle);
      for (const skill of ['casual', 'club', 'strong'] as const) expect(gameBotOptions(game, skill)).toEqual(levelOptions(game, skill));
      expect(gameBotOptions(game, 'beginner', undefined, boss)).toEqual(levelOptions(game, 'beginner', undefined, boss));
    }, 30);
  });
  it('keeps the switches of a match through its save, and an old save has none', () => {
    const writer = new SaveWriter(() => {}), game = battleGame();
    beginBot(game, true); writer.replace();
    walk(game, 5, () => {}, 6);
    const save = snapshot(new DraftTurn(game));
    expect(save.bot).toEqual(BATTLE_NOW);
    expect(writer.game(save, prefs, true)).toBe(true);
    const again = readStored().resume!.game;
    expect(botOf(again)).toEqual(BATTLE_NOW);
    if (again.pos.turn === 1) expect(gameBotOptions(again, 'beginner')).toEqual(gameBotOptions(game, 'beginner'));

    const { bot: _bot, ...old } = save;
    expect(gameJSON(old as Save)).toBe(gameJSON(save)); // the same game: the switches are no change of it
    writer.replace(); expect(writer.game(old as Save, prefs, true)).toBe(true);
    const yesterday = readStored().resume!.game;
    expect(botOf(yesterday)).toEqual([]);
    expect(gameBotOptions(yesterday, 'beginner')).toEqual(levelOptions(yesterday, 'beginner'));
    expect(snapshot(new DraftTurn(yesterday))).not.toHaveProperty('bot');
  });
  it('leaves out what it does not know', () => {
    const game = match();
    for (const saved of [undefined, null, 'battle', { battle: true }, ['later'], [7]]) { keepBot(game, saved); expect(botOf(game)).toEqual([]); }
    keepBot(game, ['later', 'battle']); expect(botOf(game)).toEqual(['battle']);
    beginBot(game, false); expect(botOf(game)).toEqual(MATCH_NOW);
  });
});

describe('the short battle', () => {
  it('makes no slip while he is far behind, and never walks back into a position that was there', () => {
    let far = 0, focused = 0, friendly = 0, fresh = 0;
    const alone = { ...FIRST_BATTLE, fen: '4k3/pp5p/8/3p1p2/2A3S1/8/P4PP1/2QR2K1 w - - 0 1' };
    for (const [seed, start] of [[1, FIRST_BATTLE], [2, FIRST_BATTLE], [3, FIRST_BATTLE], [5, alone]] as const) walk(battleGame(start), seed, game => {
      beginBot(game, true);
      const plan = gameBotOptions(game, 'beginner'), lead = materialLead(game.pos, 1), been = new Set(game.history.map(h => game.context.repetitionIdentity(h.pos)));
      if (lead <= -BATTLE_BOT.far) { far++; expect(plan.candidates).toBeUndefined(); expect(plan.maxDepth).toBe(BATTLE_BOT.farDepth); }
      else if (plan.candidates?.skill === 'casual') focused++; else if (plan.candidates) friendly++;
      const back = (m: Game['legal'][number]) => been.has(game.context.repetitionIdentity(game.context.makeMove(game.pos, m)));
      if (plan.rootMoves?.some(back)) expect(plan.rootMoves.every(back)).toBe(true);
      if (game.legal.some(back)) { fresh++; if (!game.legal.every(back)) expect(plan.rootMoves).toBeDefined(); }
      expect(gameBotOptions(game, 'beginner')).toEqual(plan); // the same after a reload
    });
    for (const seen of [far, focused, friendly, fresh]) expect(seen).toBeGreaterThan(0);
  }, 30_000);
  it('looks closer in the battles after the first: At the Door never has a Friendly turn', () => {
    walk(battleGame(BATTLES[2]), 1, game => { beginBot(game, true); expect(gameBotOptions(game, 'beginner').candidates?.skill).not.toBe('beginner'); }, 30);
  });
});

describe('a match that a beginner can win', () => {
  const share = (start: () => Game, seeds: number[]) => {
    let turns = 0, away = 0;
    for (const seed of seeds) walk(start(), seed, game => {
      const plan = levelOptions(game, 'beginner');
      keepBot(game, ['easy']);
      const now = gameBotOptions(game, 'beginner');
      if (!plan.candidates) { expect(now).toEqual(plan); return; } // far ahead he ends the match, as before
      turns++;
      if (now.candidates!.margin === plan.candidates.margin && JSON.stringify(now.rootMoves) === JSON.stringify(plan.rootMoves)) { expect(now).toEqual(plan); return; }
      away++;
      for (const move of now.rootMoves ?? []) expect(game.legal).toContain(move);
      expect(now.rootMoves === undefined || now.rootMoves.length > 0).toBe(true);
    }, 80);
    return away / turns;
  };
  it('looks away on some turns with the first army and with powers, and never with a dealt army of pieces', () => {
    const powers = () => match(rulesOf('powers', [{ king: 'Mud', power: 'Leap' }, { king: 'Shadow', power: 'Darkness' }], [[], []]));
    const dealt = () => new Game('RNBQKBNR', rulesOf('pieces', [null, null], [[], []]));
    // A turn on which he looks away can still have the plan of Friendly: then he had nothing to overlook.
    for (const [start, away] of [[match, EASY_AWAY.first], [powers, EASY_AWAY.powers]] as const) {
      const seen = share(start, [1, 2]);
      expect(seen).toBeGreaterThan(0); expect(seen).toBeLessThan(away + .1);
    }
    expect(share(dealt, [1])).toBe(0);
  }, 30_000); // a full test run shares the processor
});

describe('the cards of Friendly', () => {
  const kings: Rules['kings'] = [{ king: 'Mud', power: 'March' }, { king: 'Shadow', power: 'Darkness' }];
  const held = (m: Game['legal'][number]) => !!m.power && HELD.includes(TAG_POWER[m.power]);
  it('keeps the held cards in his hand, plays the others, and plays a held one when he has no other move', () => {
    let kept = 0, open = 0;
    for (const [seed, hand] of [[1, ['Strike', 'Mimic', 'SkyLift', 'Freeze']], [2, ['Vault', 'Firewall', 'Burn', 'Flight']]] as const) walk(match(rulesOf('both', kings, [hand, hand])), seed, game => {
      const plan = levelOptions(game, 'beginner');
      keepBot(game, ['hold']);
      const now = gameBotOptions(game, 'beginner'), from = plan.rootMoves ?? game.legal, moves = now.rootMoves ?? game.legal;
      if (from.some(held) && !from.every(held)) { kept++; expect(moves).toEqual(from.filter(m => !held(m))); expect({ ...now, rootMoves: 0 }).toEqual({ ...plan, rootMoves: 0 }); }
      else expect(now).toEqual(plan);
      if (moves.some(m => m.power && !held(m))) open++;
    }, 30);
    expect(kept).toBeGreaterThan(0); expect(open).toBeGreaterThan(0);
  });
  it('changes nothing in a match without cards', () => {
    walk(match(rulesOf('powers', [{ king: 'Flame', power: 'Strike' }, { king: 'Flame', power: 'Strike' }], [[], []])), 3, game => {
      keepBot(game, ['hold']); expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner'));
    }, 30);
  });
});
