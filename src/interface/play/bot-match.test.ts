import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameBotOptions as levelOptions } from '../../ai/bot-policy';
import { materialLead } from '../../ai/bot-sight';
import { FIRST_DEAL } from '../../first-deal';
import { Game } from '../../game';
import { mulberry32 } from '../../gauntlet/rng';
import type { Rules } from '../../rules/rules';
import { gameJSON, type Save } from '../../screen/save';
import { gameBotOptions, BATTLE_BOT, CARDS_PLAYED, EASY } from './bot-match';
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
    expect(again.backRank).toBe(''); // a dealt army never plays the battle Bot, so a battle must come back without one
    expect(gameBotOptions(again, 'beginner')).toEqual(gameBotOptions(game, 'beginner'));

    const { bot: _bot, ...old } = save;
    expect(gameJSON(old as Save)).toBe(gameJSON(save)); // the same game: the switches are no change of it
    writer.replace(); expect(writer.game(old as Save, prefs, true)).toBe(true);
    const yesterday = readStored().resume!.game;
    expect(botOf(yesterday)).toEqual([]);
    expect(gameBotOptions(yesterday, 'beginner')).toEqual(levelOptions(yesterday, 'beginner'));
    expect(snapshot(new DraftTurn(yesterday))).not.toHaveProperty('bot');
  });
  it('never plays the battle Bot in a full match, whatever a damaged save says', () => {
    walk(match(), 6, game => {
      keepBot(game, ['easy', 'hold']); const plan = gameBotOptions(game, 'beginner');
      keepBot(game, ['battle', 'easy', 'hold']); expect(gameBotOptions(game, 'beginner')).toEqual(plan);
    }, 30);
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
    let turns = 0, careless = 0;
    for (const seed of seeds) walk(start(), seed, game => {
      keepBot(game, ['easy']);
      const plan = levelOptions(game, 'beginner'), now = gameBotOptions(game, 'beginner');
      if (start === match && game.history.length < 2 * EASY.calm) { expect(now).toEqual(levelOptions(game, 'casual')); return; } // no gift in the opening
      if (plan.candidates?.gentle) turns++;
      if (!now.candidates?.careless) { expect(now).toEqual(plan); return; }
      careless++;
      expect(plan.candidates?.gentle).toBe(true); // never when he can take back, his Queen is attacked or he ends the match
      expect(now).toEqual({ ...plan, candidates: { ...plan.candidates, careless: EASY.slip, margin: EASY.slip } });
    }, 60);
    return careless / turns;
  };
  it('is careless on a share of his turns with the first army and with powers, and never with a dealt army of pieces', () => {
    const powers = () => match(rulesOf('powers', [{ king: 'Mud', power: 'Leap' }, { king: 'Shadow', power: 'Darkness' }], [[], []]));
    const dealt = () => new Game('RNBQKBNR', rulesOf('pieces', [null, null], [[], []]));
    for (const [start, wanted] of [[match, EASY.first], [powers, EASY.powers]] as const) {
      const seen = share(start, [1, 2, 3, 4, 5, 6, 7, 8]);
      expect(seen).toBeGreaterThan(wanted - .15); expect(seen).toBeLessThan(wanted + .15);
    }
    expect(share(dealt, [1])).toBe(0);
  }, 30_000); // a full test run shares the processor
  it('always sees that he can take back a Queen', () => {
    const line = 'h2-h3 c7-c6 Nc1-d3 c6-c5 Nd3xc5 Nc8-d6 Nc5-a4 Nd6-c4 Na4-c3 Nc4-d6 a2-a4 Ad8-c7 e2-e3 b7-b5 Nc3xb5 Nd6xb5 a4xb5 d7-d6 b2-b3 Ac7-d7 Bf1-e2 Rb8-d8 Qa1-a4 Qa8-d5 Qa4xa7 Qd5-c5 Qa7xc5';
    const game = match(), find = (lan: string) => game.legal.find(m => game.context.toLan(game.pos, m) === lan);
    for (const lan of line.split(' ')) game.play(find(lan)!);
    keepBot(game, ['easy']);
    expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner'));
    expect(gameBotOptions(game, 'beginner').rootMoves ?? game.legal).toContain(find('d6xc5'));
  });
});

describe('the cards of Friendly', () => {
  const kings: Rules['kings'] = [{ king: 'Mud', power: 'March' }, { king: 'Shadow', power: 'Darkness' }];
  it('plays only so many cards, ends a card that he began, and plays another one when he has no other move', () => {
    let kept = 0, open = 0;
    for (const [seed, hand] of [[1, ['Strike', 'Mimic', 'SkyLift', 'Freeze']], [2, ['Vault', 'Firewall', 'Burn', 'Flight']]] as const) for (const [mode, theirs] of [['both', kings], ['cards', [null, null]]] as const) walk(match(rulesOf(mode, theirs, [hand, hand])), seed, game => {
      const plan = levelOptions(game, 'beginner'), side = game.pos.turn, again = game.history.at(-1)?.pos.turn === side;
      keepBot(game, ['hold']);
      const now = gameBotOptions(game, 'beginner'), from = plan.rootMoves ?? game.legal, bare = from.filter(m => !m.power);
      const played = (game.pos.used?.[side] ?? 0).toString(2).replaceAll('0', '').length;
      if (played < CARDS_PLAYED || again || !bare.length || bare.length === from.length) { expect(now).toEqual(plan); open++; }
      else { kept++; expect(now).toEqual({ ...plan, rootMoves: bare }); }
    }, 60);
    expect(kept).toBeGreaterThan(0); expect(open).toBeGreaterThan(0);
  });
  it('changes nothing in a match without cards', () => {
    walk(match(rulesOf('powers', [{ king: 'Flame', power: 'Strike' }, { king: 'Flame', power: 'Strike' }], [[], []])), 3, game => {
      keepBot(game, ['hold']); expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner'));
    }, 30);
  });
});
