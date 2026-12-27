import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameBotOptions as levelOptions, originalBotOptions } from '../../ai/bot-policy';
import { materialLead } from '../../ai/bot-sight';
import { FIRST_DEAL } from '../../first-deal';
import { Game } from '../../game';
import { mulberry32 } from '../../gauntlet/rng';
import type { Rules } from '../../rules/rules';
import { gameJSON, type Save } from '../../screen/save';
import { gameBotOptions, lineupCare, BATTLE_BOT, CARDS_PLAYED, EASY, LINEUP } from './bot-match';
import { moveNumber } from '../../rules/engine';
import { BATTLE_NOW, MATCH_NOW, beginBot, botOf, keepBot } from './bot-switch';
import { BATTLES, FIRST_BATTLE, battleGame } from './first/battle';
import { readStored, rulesOf, SaveWriter, snapshot, type Prefs } from './saved';
import { gameBotOptions as onPage } from './tempers-on';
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
  it('the original switches never touch Focused, Fierce or the Gauntlet', () => {
    const boss = { archetype: 'border-patrol', salt: ['test', 1] } as const;
    for (const battle of [true, false]) walk(match(), 4, game => {
      keepBot(game, battle ? BATTLE_NOW : ['easy']);
      for (const skill of ['casual', 'club', 'strong'] as const) expect(gameBotOptions(game, skill)).toEqual(levelOptions(game, skill));
      expect(gameBotOptions(game, 'beginner', undefined, boss)).toEqual(levelOptions(game, 'beginner', undefined, boss));
    }, 30);
  });
  it('restores the Bot of a full match even when the defaults change', () => {
    const game = match(), writer = new SaveWriter(() => {});
    beginBot(game, false);
    game.play(game.legal[0]);
    writer.replace();
    const save = snapshot(new DraftTurn(game));
    for (const bot of [MATCH_NOW, ['easy']] as const) {
      expect(writer.game({ ...save, bot }, { ...prefs, skill: 'club' }, true)).toBe(true);
      expect(botOf(readStored().resume!.game)).toEqual(bot);
    }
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
    expect(gameBotOptions(yesterday, 'beginner')).toEqual(originalBotOptions(yesterday, 'beginner'));
    expect(snapshot(new DraftTurn(yesterday))).not.toHaveProperty('bot');
  });
  it.each(['beginner', 'casual'] as const)('keeps the old %s plan on Continue, then uses the current plan for a new match', skill => {
    const game = match(), writer = new SaveWriter(() => {});
    game.load(game.context.fromFen('7k/8/8/8/8/8/8/KQ6 w - - 0 1'));
    writer.replace();
    expect(writer.game(snapshot(new DraftTurn(game)), { ...prefs, skill }, true)).toBe(true);
    const restored = readStored().resume!.game;
    const old = onPage(restored, skill);
    expect(old.finish).toBeUndefined();
    expect(old.candidates?.skill).toBe(skill);
    expect(old.candidates?.steady).toBeUndefined();
    if (skill === 'beginner') expect(old.maxDepth).toBe(2);
    beginBot(restored, false);
    expect(onPage(restored, skill)).toMatchObject({ finish: true, maxDepth: 6 });
  });
  it('reopens a Focused match with the original king style, even after a change of defaults', () => {
    const writer = new SaveWriter(() => {});
    const game = match(rulesOf('powers', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }], [[], []]));
    game.play(game.legal[0]);
    for (const old of [true, false]) {
      if (old) keepBot(game, ['easy']);
      else beginBot(game, false);
      writer.replace();
      expect(writer.game(snapshot(new DraftTurn(game)), { ...prefs, skill: 'casual' }, true)).toBe(true);
      const restored = readStored().resume!.game;
      expect(botOf(restored)).toEqual(botOf(game));
      expect(onPage(restored, 'casual')).toEqual(onPage(game, 'casual'));
      expect(!!onPage(restored, 'casual').candidates?.temper).toBe(!old);
    }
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

describe('a Friendly for each lineup', () => {
  const powers = rulesOf('powers', [{ king: 'Mud', power: 'Leap' }, { king: 'Shadow', power: 'Darkness' }], [[], []]), plain = rulesOf('pieces', [null, null], [[], []]);
  it('counts the big pieces of the player at the start, also in an own order without a lineup code', () => {
    const care = (army: string) => lineupCare(new Game(army, plain));
    expect(['BQRGKRNL', 'QNBAKBNM'].map(care)).toEqual(['queen', 'queen']);
    expect(['MNGAKBOA', 'KNOBAANS', 'BLNGKRRM', 'RLRSKNBA'].map(army => care(army) as number / LINEUP.pieces.share)).toEqual([4, 3, 1, 0].map(n => expect.closeTo(n)));
    // The two sides differ, and both lose their big pieces later: only the start of the player counts. After a load `backRank` is empty.
    const game = new Game(undefined, plain); game.load(game.context.fromFen('qrbnkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w - - 0 1')); expect(game.backRank).toBe('');
    game.play(game.legal[0]); expect(game.pos.turn).toBe(1); expect(lineupCare(game)).toBeCloseTo(2 * LINEUP.pieces.share);
    game.play(game.legal[0]); expect(game.pos.turn).toBe(0); expect(lineupCare(game)).toBe('queen');
    // A match that began in the middle of another one: the missing pieces say nothing about its lineup.
    game.load(game.context.fromFen('q2k4/pppp4/8/8/8/8/PPPP4/Q2K4 w - - 0 20')); expect(lineupCare(game)).toBe(0);
  });
  it('looks no closer in a match with cards, and with a Queen he slips there too', () => {
    const cards = rulesOf('cards', [null, null], [['Strike', 'Mimic', 'SkyLift', 'Freeze'], ['Strike', 'Mimic', 'SkyLift', 'Freeze']]);
    expect(lineupCare(new Game('BQRGKRNL', cards))).toBe('queen'); expect(lineupCare(new Game('KNOBAANS', cards))).toBe(0);
    walk(new Game('KNOBAANS', cards), 9, game => { keepBot(game, ['easy', 'lineup']); expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner')); }, 40);
  });
  it('is Focused on more of his quiet turns with fewer big pieces, more careless with a Queen, and leaves a turn on which he looks closely', () => {
    for (const [army, rules, own] of [['KNOBAANS', plain], ['BLNGKRRM', plain], ['RLRSKNBA', plain], ['BQRGKRNL', plain], ['BQRGKRNL', plain, true], [FIRST_DEAL, powers]] as const) {
      let closely = 0, other = 0, quiet = 0, lost = 0, share = 0;
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const start = new Game(army, rules); if (own) start.load(start.pos);
        walk(start, seed, game => {
          keepBot(game, ['easy', 'lineup']);
          const plan = levelOptions(game, 'beginner'), now = gameBotOptions(game, 'beginner'), care = lineupCare(game);
          expect(gameBotOptions(game, 'beginner')).toEqual(now); // the same after a reload
          if (!plan.candidates?.gentle) { closely++; expect(now).toEqual(plan); return; } // he takes back, his Queen is attacked or he ends the match
          if (care === 'queen' && moveNumber(game.pos) <= LINEUP.calm) { expect(now).toEqual(levelOptions(game, 'casual')); return; } // calm at the start
          if (care === 'queen' && materialLead(game.pos, 1) <= -(rules === powers ? LINEUP.powers : LINEUP.pieces).lost) { lost++; expect(now).toEqual(plan); return; }
          quiet++; share = care === 'queen' ? 1 : care;
          if (now.candidates?.skill === 'beginner' && !now.candidates.careless) { expect(now).toEqual(plan); return; }
          other++; expect(now).toEqual(care === 'queen' ? { ...plan, candidates: { ...plan.candidates, careless: LINEUP.slip, margin: LINEUP.slip, ...(rules === powers && { often: LINEUP.powers.often }) } } : levelOptions(game, 'casual'));
        });
      }
      expect(closely).toBeGreaterThan(0); expect(quiet).toBeGreaterThan(60); expect(Math.abs(other / quiet - share)).toBeLessThan(.12);
      if (army === 'BQRGKRNL') expect(lost).toBeGreaterThan(0);
    }
  }, 60_000);
  it('with powers and no Queen he plays as the switch `easy` alone', () => {
    walk(new Game('BLNGKRRM', powers), 5, game => {
      keepBot(game, ['easy']); const before = gameBotOptions(game, 'beginner');
      keepBot(game, ['easy', 'lineup']); expect(gameBotOptions(game, 'beginner')).toEqual(before);
    }, 40);
  });
  it('is calm for three of his turns, also when he moves twice in one of them', () => {
    const frost = rulesOf('powers', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Frost', power: 'Freeze' }], [[], []]);
    let calm = 0, after = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const game = new Game('KLBBMQSR', frost), random = mulberry32(seed); keepBot(game, ['easy', 'lineup']);
      while (game.status === 'playing' && moveNumber(game.pos) < 6) {
        const turn = moveNumber(game.pos), held = game.legal.filter(m => m.power);
        if (game.pos.turn === 1 && levelOptions(game, 'beginner').candidates?.gentle && materialLead(game.pos, 1) > -LINEUP.powers.lost) {
          const now = gameBotOptions(game, 'beginner');
          if (turn <= 3) { expect(now).toEqual(levelOptions(game, 'casual')); if (game.history.length >= 6) calm++; } else { expect(now.candidates?.careless).toBe(LINEUP.slip); after++; }
        }
        const from = game.pos.turn === 1 && held.length ? held : game.legal; game.play(from[Math.floor(random() * from.length)]);
      }
    }
    expect(calm).toBeGreaterThan(0); expect(after).toBeGreaterThan(0);
  });
  it('leaves the first match as it was, and an open match keeps the Bot that it began with', () => {
    walk(match(), 7, game => {
      keepBot(game, ['easy']); const before = gameBotOptions(game, 'beginner');
      keepBot(game, ['easy', 'lineup']); expect(gameBotOptions(game, 'beginner')).toEqual(before);
    }, 40);
    walk(new Game('KNOBAANS', plain), 8, game => { keepBot(game, ['easy']); expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner')); }, 40);
  });
  it.each(['QRNGKABS', 'QRLAKBBS', 'QROAKBBS', 'QRMAKBBS'])('keeps the first-match plan for %s without changing an older save', back => {
    const game = new Game(back, plain);
    beginBot(game, false);
    game.playLan(['a2-a3']);
    expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'casual'));
    keepBot(game, ['easy']);
    expect(gameBotOptions(game, 'beginner')).toEqual(levelOptions(game, 'beginner'));
    game.playLan(['a7-a6', 'b2-b3', 'b7-b6', 'c2-c3']);
    expect(game.history).toHaveLength(5);
    expect(levelOptions(game, 'beginner').candidates?.gentle).toBe(true);
    beginBot(game, false);
    expect(gameBotOptions(game, 'beginner').candidates?.skill).toBe('beginner');
  });
  it('is on in every new match, and Focused and Fierce do not change', () => {
    const game = new Game('KNOBAANS', plain); beginBot(game, false); expect(botOf(game)).toContain('lineup');
    for (const skill of ['casual', 'club'] as const) expect(gameBotOptions(game, skill)).toEqual(levelOptions(game, skill));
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

it.each(['Mercy', 'HolyLight'] as const)('keeps the previous Friendly for %s against Darkness only on the first lineup without cards', power => {
  const kings = [{ king: 'Spirit', power }, { king: 'Shadow', power: 'Darkness' }] as const;
  const powers = rulesOf('powers', [...kings], [[], []]);
  const game = match(powers);
  beginBot(game, false);
  const current = MATCH_NOW;
  expect(botOf(game)).toContain('spirit');
  game.playLan(['a2-a3']);
  const opening = gameBotOptions(game, 'beginner');
  keepBot(game, ['easy']);
  expect(opening).toEqual(gameBotOptions(game, 'beginner'));
  beginBot(game, false);
  const writer = new SaveWriter(() => {});
  writer.replace();
  const save = snapshot(new DraftTurn(game));
  for (const bot of [current, ['easy', 'lineup']] as const) {
    expect(writer.game({ ...save, bot }, prefs, true)).toBe(true);
    const restored = readStored().resume!.game;
    expect(botOf(restored)).toEqual(bot);
    keepBot(game, bot);
    expect(gameBotOptions(restored, 'beginner')).toEqual(gameBotOptions(game, 'beginner'));
  }
  expect(gameBotOptions(game, 'beginner')).not.toEqual(opening);
  const manual = match(powers);
  manual.load(manual.pos);
  beginBot(manual, false);
  manual.playLan(['a2-a3']);
  expect(gameBotOptions(manual, 'beginner')).toEqual(opening);
  manual.load(manual.context.fromFen('qrnakbbs/pppppppp/8/8/8/8/PPPPPPPP/RQNAKBBS w - - 0 1'));
  for (const other of [manual, new Game('QRLAKBBS', powers), match(rulesOf('powers', [kings[1], kings[0]], [[], []])),
    match(rulesOf('both', [...kings], [['Strike'], ['Strike']]))]) {
    beginBot(other, false);
    expect(botOf(other)).toEqual(MATCH_NOW);
    other.playLan(['a2-a3']);
    const regular = gameBotOptions(other, 'beginner');
    keepBot(other, ['easy', 'lineup']);
    expect(gameBotOptions(other, 'beginner')).toEqual(regular);
  }
});
