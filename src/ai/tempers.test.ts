/** Six tempers (src/ai/tempers.ts): off changes nothing, on is bounded taste, and no temper gives away a mate. */
import { describe, expect, it, vi } from 'vitest';
import { Game } from '../game';
import { KINGS, type KingName } from '../rules/rules';
import { parseSq } from '../rules/engine';
import { gameBotOptions, legalBotMove } from './bot-policy';
import { search, searchOwned, type SearchOptions } from './search';
import { FADED, FULL_UNTIL, LATE, PULL, TEMPERS, lastMoves, likedMoves, ownMistakes, preyOf, pullAt, signsOf, tasteOf, waysOut, withTemper } from './tempers';

const NAMES = Object.keys(KINGS) as KingName[];
const at = (fen: string) => { const g = new Game('RNBQKBNR', { kings: [null, null] }); g.load(g.context.fromFen(fen)); return g; };
const move = (g: Game, from: string, to: string) => g.legal.find(m => m.from === parseSq(from) && m.to === parseSq(to))!;
const fixed = (o: any) => { const { timeMs: _t, ...rest } = o; return { ...rest, maxDepth: rest.maxDepth ?? 2 }; };
it('allows time for a second probe of a signature move before starting the next Fierce pass', () => {
  const g = new Game('RNBQKBNR', { kings: [{ king: 'Shadow', power: 'Darkness' }, null] });
  g.load(g.context.fromFen('7k/8/8/8/4p3/8/3P4/K7 w - - 0 10'));
  const plan = { ...gameBotOptions(g, 'club'), timeMs: 800, maxDepth: 2 };
  const pass = (opts: SearchOptions, elapsed: number) => {
    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(elapsed);
    try { return searchOwned({}, g.rules, g.pos, opts).depth; } finally { clock.mockRestore(); }
  };
  expect(pass(plan, 304)).toBe(2);
  expect(pass(withTemper(plan), 304)).toBe(1);
  expect(pass(withTemper(plan), 100)).toBe(2);
});
/** The Bot's move for `king`, today or with his temper. */
function answer(g: Game, king: KingName, skill: 'beginner' | 'casual' | 'club', on: boolean) {
  const plan = gameBotOptions(g, skill, undefined, undefined, king), r = searchOwned({}, g.rules, g.pos, fixed(on ? withTemper(plan) : plan)); // a new owner: no table of the last search
  return { move: legalBotMove(g, r.move)!, r };
}
const MIDDLE = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3N4/2N1B3/PPP1BPPP/R2Q1RK1 w - - 6 11';

describe('the switch', () => {
  it('is off in every plan of the Bot, and only withTemper sets it', () => {
    const g = at(MIDDLE);
    for (const skill of ['beginner', 'casual', 'club', 'strong'] as const) for (const king of NAMES) {
      const plan = gameBotOptions(g, skill, undefined, undefined, king);
      expect(plan.candidates).not.toHaveProperty('temper');
      expect(withTemper(plan).candidates?.temper).toBe(skill === 'strong' ? undefined : true);
      if (skill === 'strong') expect(withTemper(plan)).toBe(plan);
    }
  });
  it('leaves the Gauntlet and a search with no choice alone', () => {
    const g = at(MIDDLE), boss = gameBotOptions(g, 'casual', undefined, { archetype: 'flame-champion', salt: 'x', king: 'Flame' });
    expect(withTemper(boss)).toBe(boss);
    const finish: SearchOptions = { maxDepth: 6, finish: true };
    expect(withTemper(finish)).toBe(finish);
  });
  it('hands your last move to the king who copies it, his own to the kings who do not go straight back, and refuses a wrong one', () => {
    const g = at(MIDDLE), last = { from: 12, to: 28 };
    const own = { from: 1, to: 18 };
    for (const king of NAMES) expect((withTemper(gameBotOptions(g, 'casual', undefined, undefined, king), last, own).candidates as any).last).toEqual(king === 'Spirit' ? last : king === 'Stratus' || king === 'Flame' || king === 'Frost' ? own : undefined);
    const ask = (over: object) => () => search(g.pos, { maxDepth: 2, candidates: { k: 6, margin: 100, skill: 'casual', seed: 1, king: 'Spirit', ...over } });
    expect(ask({ last })).toThrow('Invalid search candidate request');
    expect(ask({ temper: true, last: { from: 12, to: 64 } })).toThrow('Invalid search candidate request');
  });
  it('knows your last move and his own, also after a turn of two moves', () => {
    const at = (turn: 0 | 1, from: number, pass = false) => ({ pos: { turn }, move: { from, to: from + 1, captures: [], pass } as any }), froms = (h: any, side: 0 | 1) => lastMoves(h, side).map(m => m?.from);
    const history = [at(0, 1), at(1, 2), at(0, 3), at(0, 4)];
    expect(froms(history, 1)).toEqual([4, 2]); expect(froms(history, 0)).toEqual([2, 4]); expect(froms([], 0)).toEqual([undefined, undefined]); expect(froms([at(0, 5), at(0, 6, true)], 0)).toEqual([undefined, 5]);
  });
  it('needs a king', () => {
    expect(() => search(at(MIDDLE).pos, { maxDepth: 2, candidates: { k: 6, margin: 100, skill: 'casual', seed: 1, temper: true } })).toThrow('Invalid search candidate request');
  });
});

describe('the signs', () => {
  const signs = (fen: string, from: string, to: string) => { const g = at(fen); return signsOf(g.pos, () => true)(move(g, from, to)); };
  it('sees a check, a trade, a step out of an attack and a visit past the middle', () => {
    expect(signs('4k3/8/8/8/8/8/4K3/3R4 w - - 0 40', 'd1', 'd8')).toEqual(expect.arrayContaining(['check', 'past', 'far', 'near']));
    expect(signs('3rk3/8/8/8/8/8/8/3RK3 w - - 0 40', 'd1', 'd8')).toContain('trade');
    expect(signs('4k3/8/8/2p5/3N4/8/8/4K3 w - - 0 40', 'd4', 'f3')).toEqual(expect.arrayContaining(['stepAway', 'back']));
    expect(signs('4k3/8/8/8/8/8/8/3RK3 w - - 0 40', 'd1', 'd2')).not.toContain('past');
    expect(signs('4k3/8/8/8/8/8/8/3RK3 w - - 0 40', 'd1', 'd2')).toContain('wake');
    expect(signs('4k3/8/8/8/8/8/3R4/4K3 w - - 0 40', 'd2', 'd3')).not.toContain('wake');
  });
  it('sees the king walk out, and the door that opens for him', () => {
    expect(signs('4k3/8/8/8/8/8/8/3RK3 w - - 0 40', 'e1', 'e2')).toEqual(['kingOut']);
    expect(signs('4k3/8/8/8/8/8/4P3/3RK3 w - - 0 40', 'e2', 'e4')).toEqual(expect.arrayContaining(['pawn', 'door']));
    expect(signs('4k3/8/8/8/8/8/P7/3RK3 w - - 0 40', 'a2', 'a4')).not.toContain('door');
  });
  it('sees the king go back when it gets hot around him, and only then', () => {
    const g = at('4k3/pppp4/8/q7/5K2/8/PPP3PP/RN6 w - - 0 11'), signs = signsOf(g.pos, () => true, { hot: 1, row: 3 });
    expect(signs(move(g, 'f4', 'f3'))).toContain('cool');
    expect(signs(move(g, 'f4', 'f3'))).not.toContain('kingHome');
    expect(signs(move(g, 'f4', 'e4'))).not.toContain('cool'); // the Queen looks along that line too
    const quiet = at('4k3/pppp4/8/8/5K2/8/PPP3PP/RN6 w - - 0 11');
    expect(signsOf(quiet.pos, () => true, { hot: 1, row: 3 })(move(quiet, 'f4', 'f3'))).not.toContain('cool');
    // Out of the last row that he may walk to, or into the heat: a price.
    expect(signs(move(g, 'f4', 'e4'))).toContain('kingFar');
    expect(signsOf(quiet.pos, () => true, { hot: 1, row: 3 })(move(quiet, 'f4', 'f5'))).toContain('kingFar');
  });
  it('knows a copy: at once, and some moves later', () => {
    const g = at('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    g.play(move(g, 'e2', 'e4'));
    const last = { from: parseSq('e2'), to: parseSq('e4') }, signs = signsOf(g.pos, () => true, undefined, last);
    expect(signs(move(g, 'e7', 'e5'))).toEqual(expect.arrayContaining(['copy', 'mirror']));
    expect(signs(move(g, 'e7', 'e6'))).not.toContain('copy');
    expect(signsOf(g.pos, () => true)(move(g, 'e7', 'e5'))).not.toContain('copy');
    g.play(move(g, 'a7', 'a6')); g.play(move(g, 'g1', 'f3'));
    const later = signsOf(g.pos, () => true, undefined, { from: parseSq('g1'), to: parseSq('f3') })(move(g, 'e7', 'e5'));
    expect(later).toContain('mirror'); expect(later).not.toContain('copy');
  });
  it('the hunt of Frost: he attacks the piece that came furthest, takes its ways out, and captures it', () => {
    const prey = (fen: string) => { const s = preyOf(at(fen).pos); return s < 0 ? '' : 'abcdefgh'[s & 7] + ((s >> 3) + 1); };
    expect(prey('4k3/8/8/8/2r5/8/8/4K3 w - - 0 20')).toBe('c4');
    expect(prey('4k3/8/2b5/8/2r5/8/8/4K3 w - - 0 20')).toBe('c4');
    expect(prey('4k3/8/8/8/2p5/8/8/4K3 w - - 0 20')).toBe(''); // a pawn is no prey
    expect(prey('4k3/8/2n5/8/8/8/8/4K3 w - - 0 2')).toBe(''); // two rows out: too near its home for the first turns
    expect(prey('4k3/8/2n5/8/8/8/8/4K3 w - - 0 10')).toBe('c6');
    expect(signs('4k3/8/8/8/2n5/8/1P6/4K3 w - - 0 20', 'b2', 'b3')).toContain('chase');
    expect(signs('4k3/8/8/8/1pn5/8/P7/4K3 w - - 0 20', 'a2', 'a3')).not.toContain('chase');
    expect(signs('4k3/8/8/8/2n5/1P6/8/4K3 w - - 0 20', 'b3', 'c4')).toEqual(expect.arrayContaining(['bite', 'repel', 'crack']));
    expect(signs('4k3/8/8/8/7n/8/8/1B2K3 w - - 0 20', 'b1', 'e4')).toContain('cage'); // f3 and g2 are shut too
    expect(signs('4k3/8/8/8/7n/8/3B4/4K3 w - - 0 20', 'd2', 'f4')).not.toContain('cage'); // it covers none of its squares
    expect(waysOut(at('4k3/8/8/8/8/8/8/n3K3 w - - 0 20').pos.board, 0, 0)).toBe(2);
  });
  it('the slide of Earth: pawns that hold hands, kick and burst, and pieces that pour through the open file', () => {
    expect(signs('4k3/8/8/3n4/8/2P5/4P3/4K3 w - - 0 20', 'c3', 'c4')).toEqual(expect.arrayContaining(['roll', 'kick']));
    expect(signs('4k3/8/8/8/3P4/8/2P5/4K3 w - - 0 20', 'c2', 'c4')).toContain('pair');
    expect(signs('4k3/8/8/8/8/8/P6P/4K3 w - - 0 20', 'a2', 'a4')).not.toContain('pair');
    expect(signs('4k3/8/8/2p5/8/3P4/8/4K3 w - - 0 20', 'd3', 'd4')).not.toContain('burst'); // nobody guards it
    expect(signs('4k3/8/8/2p5/8/3PP3/8/4K3 w - - 0 20', 'd3', 'd4')).toContain('burst');
    expect(signs('4k3/8/8/8/8/8/1P6/R3K3 w - - 0 20', 'a1', 'a5')).toContain('pour');
    expect(signs('4k3/8/8/8/8/8/PP6/3RK3 w - - 0 20', 'd1', 'b1')).not.toContain('pour'); // his own pawn shuts that file
    expect(signs('4k3/8/8/8/P7/8/8/4K3 w - - 0 20', 'a4', 'a5')).toContain('run');
  });
  it('Frost and Earth make mistakes that a person makes', () => {
    const kind = (fen: string, from: string, to: string, king: KingName = 'Frost') => { const g = at(fen); return tasteOf(g.pos, king, 'beginner')!.human!(move(g, from, to)); };
    for (const king of ['Frost', 'Mud'] as const) {
      expect(kind('4k3/8/3p4/4n3/8/8/8/4RK2 w - - 0 20', 'e1', 'e5', king)).toBe(2); // too greedy: a pawn guards the Knight
      expect(kind('4k3/8/8/3q4/8/8/4N3/4K3 w - - 0 20', 'e2', 'c3', king)).toBe(2); // eager: he goes for the Queen
      expect(kind('4k3/2p5/1p6/N3q3/8/2P5/3P4/5K2 w - - 0 20', 'd2', 'd4', king)).toBe(2); // too busy: he goes for the Queen and forgets his Knight
      expect(kind('4k3/2p5/1p6/N3n3/8/2P5/3P4/5K2 w - - 0 20', 'd2', 'd4', king)).toBe(2); // as big as the Knight that he forgets
      expect(kind('4k3/2p5/1p6/R3n3/8/2P5/3P4/5K2 w - - 0 20', 'd2', 'd4', king)).toBe(0); // a Rook for a Knight: no
      expect(kind('4k3/8/3p4/4n3/8/8/8/4QK2 w - - 0 20', 'e1', 'e5', king)).toBe(0); // but never the Queen for a Knight
      expect(kind('3r3k/6pp/8/3N4/3R4/8/6PP/6K1 w - - 0 20', 'd5', 'b6', king)).toBe(0); // he uncovers his Rook
      expect(kind('3rr3/1p4pk/6pp/3B4/8/8/3Q2PP/6K1 w - - 0 20', 'd5', 'b7', king)).toBe(0); // a pawn, and his Queen is gone
      expect(kind('R7/7k/8/8/8/8/p7/6K1 w - - 0 20', 'a8', 'd8', king)).toBe(0); // he lets a pawn promote
      expect(kind('6k1/8/8/4q3/8/8/8/2B3K1 w - - 0 20', 'c1', 'f4', king)).toBe(0); // the Queen that he goes for just captures him
      expect(kind('4k3/8/8/1p6/8/8/P7/4K3 w - - 0 20', 'a2', 'a4', king)).toBe(0); // a pawn for nothing
      expect(kind('4k3/8/8/8/3p4/4N3/7P/4K3 w - - 0 20', 'h2', 'h3', king)).toBe(0); // his Knight stands attacked, and he sleeps
      expect(kind('4k3/8/8/8/8/2N5/7P/4K3 w - - 0 20', 'c3', 'b1', king)).toBe(0); // a step back
      expect(kind('4k3/8/8/8/8/2N5/7P/4K3 w - - 0 20', 'h2', 'h3', king)).toBe(1); // only too small
    }
    for (const king of ['Flame', 'Stratus', 'Spirit', 'Shadow'] as const) expect(tasteOf(at(MIDDLE).pos, king, 'beginner')!.human).toBeUndefined();
  });
  it('and at Friendly he never plans another one', () => {
    let planned = 0;
    for (const king of ['Frost', 'Mud'] as const) for (let seed = 1; seed <= 12; seed++) {
      const g = at(MIDDLE), plan: any = withTemper(gameBotOptions(g, 'beginner', undefined, undefined, king)), o = fixed({ ...plan, candidates: { ...plan.candidates, seed } }), r = searchOwned({}, g.rules, g.pos, o);
      if (r.shortlist?.reason !== 'slip') continue;
      planned++; expect(tasteOf(g.pos, king, 'beginner')!.human!(legalBotMove(g, r.move)!)).toBeGreaterThan(0);
    }
    expect(planned).toBeGreaterThan(2);
  }, 40000);
  it('sees what is left for nothing after the move', () => {
    expect(signs('4k3/8/8/1p6/8/8/P7/4K3 w - - 0 20', 'a2', 'a4')).toContain('spill');
    expect(signs('4k3/8/8/1p6/8/1P6/P7/4K3 w - - 0 20', 'a2', 'a4')).not.toContain('spill');
  });
  it('sees a stone of the wall, and not a pawn that runs on', () => {
    expect(signs('4k3/8/8/8/8/8/P7/4K3 w - - 0 40', 'a2', 'a3')).toContain('wall');
    expect(signs('4k3/8/8/8/8/8/P7/4K3 w - - 0 40', 'a2', 'a4')).not.toContain('wall');
    expect(signs('4k3/8/8/8/8/P7/8/4K3 w - - 0 40', 'a3', 'a4')).not.toContain('wall');
  });
  it('knows a step straight back', () => {
    const g = at('4k3/8/8/8/8/8/8/3RK3 w - - 0 40'), own = { from: parseSq('d5'), to: parseSq('d1') };
    expect(signsOf(g.pos, () => true, undefined, own)(move(g, 'd1', 'd5'))).toEqual(expect.arrayContaining(['again', 'undo']));
    const on = signsOf(g.pos, () => true, undefined, own)(move(g, 'd1', 'd4'));
    expect(on).toContain('again'); expect(on).not.toContain('undo');
    expect(signsOf(g.pos, () => true, undefined, own)(move(g, 'e1', 'e2'))).not.toContain('again');
  });
  it('does not call it a copy when a piece only goes back home', () => {
    const g = at('rnbqkbnr/pppppppp/8/8/8/2N5/PPPPPPPP/R1BQKBNR w KQkq - 2 2');
    expect(signsOf(g.pos, () => true)(move(g, 'c3', 'b1'))).not.toContain('mirror');
  });
  it('reads the board from the side that moves', () => {
    const g = at('3rk3/8/8/8/8/8/8/4K3 b - - 0 40');
    expect(signsOf(g.pos, () => true)(move(g, 'd8', 'd3'))).toEqual(expect.arrayContaining(['past', 'far']));
    expect(signsOf(g.pos, () => true)(move(g, 'e8', 'e7'))).toEqual(['kingOut']);
  });
});

describe('the taste', () => {
  it('is whole in the opening and half of it late', () => {
    expect([pullAt(0), pullAt(FULL_UNTIL), pullAt(FADED), pullAt(400)]).toEqual([1, 1, LATE, LATE]);
    for (let ply = 1; ply < 100; ply++) expect(pullAt(ply)).toBeLessThanOrEqual(pullAt(ply - 1));
  });
  it('stays between -3 and 3 points and inside the budget of the level', () => {
    const g = at(MIDDLE);
    for (const king of NAMES) for (const skill of ['beginner', 'casual', 'club'] as const) {
      const taste = tasteOf(g.pos, king, skill)!;
      expect(taste.budget).toBeLessThanOrEqual(Math.round(PULL[skill].budget * TEMPERS[king].pull));
      for (const m of g.legal) expect(Math.abs(taste.points(m))).toBeLessThanOrEqual(3);
    }
    expect(tasteOf(g.pos, 'Flame', 'strong')).toBeUndefined();
  });
  it('proposes only moves of his own kind inside the budget, the best value first', () => {
    const g = at(MIDDLE), taste = tasteOf(g.pos, 'Mud', 'casual')!, rows = g.legal.map((m, i) => ({ move: m, loss: i % 5 * 30 }));
    const liked = likedMoves(taste, rows, 3), value = (m: (typeof liked)[number]) => taste.cp * taste.points(m) - rows.find(r => r.move === m)!.loss;
    expect(liked).toHaveLength(3);
    for (const m of liked) { expect(taste.points(m)).toBeGreaterThan(0); expect(rows.find(r => r.move === m)!.loss).toBeLessThanOrEqual(taste.budget); }
    expect(value(liked[0])).toBeGreaterThanOrEqual(value(liked[2]));
  });
  it('keeps, of the mistakes in reach, only his own', () => {
    const g = at(MIDDLE), taste = tasteOf(g.pos, 'Mud', 'beginner')!, pawn = move(g, 'a2', 'a4'), piece = move(g, 'c3', 'b5'), best = move(g, 'd4', 'c6');
    const rows = [{ move: best, score: 100 }, { move: piece, score: -50 }, { move: pawn, score: -80 }];
    expect(ownMistakes(taste, rows, 100, { slipMin: 75, slipMax: 350 }).map(r => r.move)).toEqual([best, pawn]);
  });
  it('makes no mistake with the king himself, and still walks with him when it costs little', () => {
    const g = at('4k3/pppp4/8/8/5K2/8/PPP3PP/RN6 w - - 0 11'), taste = tasteOf(g.pos, 'Shadow', 'casual')!, band = { slipMin: 75, slipMax: 350 };
    const best = move(g, 'b1', 'c3'), step = move(g, 'f4', 'e5'), pawn = move(g, 'a2', 'a3'), left = (loss: number) => ownMistakes(taste, [{ move: best, score: 100 }, { move: step, score: 100 - loss }, { move: pawn, score: -50 }], 100, band).map(r => r.move);
    expect(taste.king).toBe(parseSq('f4'));
    expect(tasteOf(at('4k3/pppp4/8/8/5K2/8/PPP3PP/RN6 w - - 0 31').pos, 'Shadow', 'casual')!.king).toBe(-1); // late, a slow king step is a mistake like any other
    expect(left(150)).not.toContain(step);
    expect(left(60)).toContain(step);
  });
  it('lets the Spirit King make no other mistake while a good copy is there', () => {
    const g = at('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); g.play(move(g, 'g1', 'f3'));
    const last = { from: parseSq('g1'), to: parseSq('f3') }, copy = move(g, 'g8', 'f6'), best = move(g, 'e7', 'e5'), other = move(g, 'a7', 'a6');
    const band = { slipMin: 75, slipMax: 350 }, rows = (loss: number) => [{ move: best, score: 100 }, { move: copy, score: 100 - loss }, { move: other, score: -50 }];
    expect(ownMistakes(tasteOf(g.pos, 'Spirit', 'beginner', last)!, rows(60), 100, band).map(r => r.move)).toEqual([best, copy]);
    expect(ownMistakes(tasteOf(g.pos, 'Mud', 'beginner')!, rows(60), 100, band).map(r => r.move)).toContain(other);
  });
});

describe('the Bot with a temper', () => {
  it('plays a legal move, the same one each time, at each level', () => {
    const g = at(MIDDLE);
    for (const king of NAMES) for (const skill of ['beginner', 'casual', 'club'] as const) {
      const one = answer(g, king, skill, true);
      expect(one.move).toBeDefined();
      expect(g.context.toLan(g.pos, answer(g, king, skill, true).move)).toBe(g.context.toLan(g.pos, one.move));
    }
  }, 60_000);
  it('never misses a mate, and never walks into one', () => {
    const win = at('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30');
    const danger = at('3r2k1/5ppp/8/8/8/1P6/P4PPP/3R2K1 w - - 0 30');
    for (const king of NAMES) for (const skill of ['casual', 'club'] as const) {
      expect(win.context.toLan(win.pos, answer(win, king, skill, true).move)).toBe('Rd1-d8');
      const after = danger.context.makeMove(danger.pos, answer(danger, king, skill, true).move);
      for (const reply of danger.context.legalMoves(after)) expect(danger.context.status(danger.context.makeMove(after, reply))).not.toBe('checkmate');
    }
  }, 60_000);
});
