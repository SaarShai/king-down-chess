/** Each king plays to his power (src/ai/power-play.ts): off changes nothing, the good moments are seen, and a mate stays a mate. */
import { describe, expect, it, onTestFinished } from 'vitest';
import { Game } from '../game';
import { parseSq, type Move } from '../rules/engine';
import { KINGS, POWERS_BALANCED, USES_RULE, setRules, type KingName, type PowerName, type Rules } from '../rules/rules';
import { gameBotOptions, legalBotMove } from './bot-policy';
import { search, searchOwned } from './search';
import { AS_TODAY, capturesBack, MOMENT, POWER_PLAY, followUps, keepAt, momentOf, usesOf, withMemory } from './power-play';
import { signsOf, temperWith, TEMPERS, withTemper, type Sign } from './tempers';

const kingOf = (power: PowerName) => (Object.keys(KINGS) as KingName[]).find(k => KINGS[k].includes(power))!;
const at = (fen: string, power: PowerName, rules: Partial<Rules> = {}) => { const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: kingOf(power), power }, null], ...rules }); g.load(g.context.fromFen(fen)); setRules(g.rules); return g; };
const use = (g: Game, from: string, to = from) => g.legal.find(m => m.power && m.from === parseSq(from) && m.to === parseSq(to))!;
const quiet = (g: Game, from: string, to: string) => g.legal.find(m => !m.power && m.from === parseSq(from) && m.to === parseSq(to))!;
const kinds = (g: Game, m: Move, last?: { from: number; to: number }) => usesOf(g.pos, g.legal, last)(m);
const signs = (g: Game, m: Move, ...want: Sign[]) => signsOf(g.pos, s => want.includes(s))(m).filter(s => want.includes(s));

describe('the plays', () => {
  it('stand for all twelve powers, and only a power that is spent has a moment', () => {
    for (const powers of Object.values(KINGS)) for (const power of powers) {
      const play = POWER_PLAY[power]!, spent = !!USES_RULE[power] && power !== 'March';
      expect(play.says.length).toBeGreaterThan(20); expect(play.weakness.length).toBeGreaterThan(20);
      expect(!!play.moment, power).toBe(spent);
    }
  });
  it('add to the temper of the right king only, and leave the king without a power alone', () => {
    expect(temperWith('Mud', '')).toBe(TEMPERS.Mud);
    expect(temperWith('Mud', 'Darkness')).toBe(TEMPERS.Mud);
    expect(temperWith('Mud', 'March').taste.march).toBe(POWER_PLAY.March!.taste!.march);
    const { pull, pulls } = POWER_PLAY.Sacrifice!, own = TEMPERS.Stratus.pull; expect([temperWith('Stratus', 'Sacrifice', 'casual').pull, temperWith('Stratus', 'Sacrifice', 'club').pull]).toEqual([own * pull!, own * pulls!.club!]); expect(temperWith('Flame', 'Haste', 'beginner').pull).toBe(TEMPERS.Flame.pull * POWER_PLAY.Haste!.pulls!.beginner!);
    expect(TEMPERS.Mud.taste).not.toHaveProperty('march');
  });
  it('never charge more than a pawn for waiting', () => { for (const play of Object.values(POWER_PLAY)) expect(play!.moment?.keep ?? 0).toBeLessThanOrEqual(90); });
  it('keep a power whole at first, and let it go in time', () => {
    for (const skill of ['beginner', 'casual', 'club'] as const) {
      const { whole, gone, least } = MOMENT[skill];
      expect([keepAt(0, skill), keepAt(whole, skill), keepAt(300, skill)]).toEqual([1, 1, least]); expect(keepAt((whole + gone) / 2, skill)).toBeCloseTo(.5); expect(keepAt(gone, skill)).toBeCloseTo(0);
    }
  });
});

describe('a good moment', () => {
  it('Freeze: the one guard of a piece that he can capture', () => {
    const g = at('4k3/8/2n5/4r3/8/8/8/4RK2 w - - 0 5', 'Freeze'); // early: the price of waiting is whole
    expect(kinds(g, use(g, 'c6'))).toContain('guard'); // the Knight guards the Rook
    expect(kinds(g, use(g, 'e5'))).toEqual(['prey', 'big']);
    const add = momentOf(g.pos, g.legal, 'Freeze', 'casual')!;
    expect(add(use(g, 'e5'))).toBeGreaterThan(add(use(g, 'c6'))); expect(add(use(g, 'e5'))).toBeLessThanOrEqual(MOMENT.casual.most);
    const trap = at('4k3/8/8/2r5/8/8/4B3/5K2 w - - 0 20', 'Freeze'); // the Bishop comes to the Rook with the move that follows
    expect(kinds(trap, use(trap, 'c5'))).toEqual([]); const near = at('4k3/8/8/1r6/8/8/6B1/5K2 w - - 0 20', 'Freeze'); expect(kinds(near, use(near, 'b5'))).toEqual(['trap', 'big']);
    const calm = at('4k3/8/2n5/8/8/8/4P3/5K2 w - - 0 5', 'Freeze');
    expect(kinds(calm, use(calm, 'c6'))).toEqual([]); expect(momentOf(calm.pos, calm.legal, 'Freeze', 'casual')!(use(calm, 'c6'))).toBe(-POWER_PLAY.Freeze!.moment!.keep);
  });
  it('Ice Wall: the piece that captures where it would be captured', () => {
    const g = at('4k3/8/2n5/4r3/8/8/7P/4RK2 w - - 0 20', 'IceWall');
    expect(kinds(g, use(g, 'e1'))).toEqual(['hunter']); expect(kinds(g, use(g, 'h2'))).toEqual([]);
    const free = at('4k3/8/8/4r3/8/8/7P/4RK2 w - - 0 20', 'IceWall'); // nobody captures it back: no wall is needed
    expect(kinds(free, use(free, 'e1'))).toEqual([]);
    const pawn = at('4k3/8/3p4/4p3/8/8/7P/4RK2 w - - 0 20', 'IceWall'); // a pawn alone is not worth the one wall
    expect(kinds(pawn, use(pawn, 'e1'))).toEqual(['raider']); expect(POWER_PLAY.IceWall!.moment!.signs.raider).toBeLessThan(POWER_PLAY.IceWall!.moment!.keep);
  });
  it('the move after the mark: he captures the frozen piece, or the walled piece captures', () => {
    const g = at('4k3/8/2n5/4r3/8/8/7P/4RK2 w - - 0 20', 'IceWall'); g.play(use(g, 'e1'));
    const add = momentOf(g.pos, g.legal, 'IceWall', 'casual')!, take = g.legal.find(m => m.captures.length)!;
    expect(g.pos.turn).toBe(0); expect(add(take)).toBeGreaterThan(0); expect(add(quiet(g, 'h2', 'h3'))).toBe(0);
    const f = at('4k3/8/8/4r3/8/8/8/4RK2 w - - 0 20', 'Freeze'); f.play(use(f, 'e5')); expect(momentOf(f.pos, f.legal, 'Freeze', 'casual')!(f.legal.find(m => m.captures.length)!)).toBeGreaterThan(0);
  });
  it('Haste: the best second step tells', () => {
    const g = at('4k3/8/8/3r4/8/8/8/N4K2 w - - 0 20', 'Haste'); // a1-b3-d4 stops; a1-c2-e3 attacks the Rook
    expect(kinds(g, use(g, 'a1', 'c2'))).toContain('hitsBig'); const f = at('4k3/8/8/8/8/8/8/N4K2 w - - 0 20', 'Haste'); expect(kinds(f, use(f, 'a1', 'c2'))).not.toContain('hitsBig');
  });
  it('Strike lands beside the king; Flight saves an attacked piece', () => {
    const g = at('4k3/pppp4/8/8/8/8/8/N4K2 w - - 0 20', 'Strike');
    expect(kinds(g, use(g, 'a1', 'g7'))).toEqual(expect.arrayContaining(['atKing', 'onward']));
    expect(kinds(g, use(g, 'a1', 'c1'))).toEqual([]);
    const f = at('4k3/8/8/8/3p4/2N5/8/5K2 w - - 0 20', 'Flight');
    expect(kinds(f, use(f, 'c3', 'h1'))).toContain('escape'); expect(kinds(f, use(f, 'c3', 'h1'), { from: parseSq('b1'), to: parseSq('c3') })).toContain('again');
  });
});

describe('the signs of a power', () => {
  it('sees a march, a slip, and the piece that hits from behind a pawn', () => {
    const m = at('4k3/8/8/8/8/P7/8/4K3 w - - 0 20', 'March'); expect(signs(m, quiet(m, 'a3', 'a5'), 'march')).toEqual(['march']);
    const lost = at('4k3/8/1p6/8/8/P7/8/4K3 w - - 0 20', 'March'); expect(signs(lost, quiet(lost, 'a3', 'a5'), 'march')).toEqual([]);
    const home = at('4k3/8/8/8/8/8/P7/4K3 w - - 0 20', 'March'); expect(signs(home, quiet(home, 'a2', 'a4'), 'march')).toEqual([]);
    const d = at('4k3/8/8/4n3/8/8/4P3/K3R3 w - - 0 20', 'Darkness');
    expect(signs(d, quiet(d, 'e2', 'd3'), 'slip', 'unveil')).toEqual(['slip', 'unveil']);
    expect(signs(d, quiet(d, 'e2', 'e3'), 'slip', 'unveil')).toEqual([]);
  });
  it('sees the king who walks up to a piece, and his long step', () => {
    const t = at('4k3/8/8/3n4/8/8/3K4/8 w - - 0 20', 'DeathTouch', { deathTouchReach: true }); // from d3 he reaches d5
    expect(signs(t, quiet(t, 'd2', 'd3'), 'stalk')).toEqual(['stalk']); expect(signs(t, quiet(t, 'd2', 'c2'), 'stalk')).toEqual([]);
    const m = at('4k3/8/8/8/8/8/3P4/3K4 w - - 0 20', 'Mercy'); expect(signs(m, quiet(m, 'd1', 'd3'), 'stride')).toEqual(['stride']);
  });
  it('reads the Mercy in this match when judging shelter, captures and king steps', () => {
    const mercy = (fen: string) => {
      const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, mercyCaptures: true, mercyAuraPawns: true, mercyAuraOrtho: true,
        kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Flame', power: 'Strike' }] });
      g.load(g.context.fromFen(fen));
      setRules(g.rules);
      return g;
    };
    const pawn = mercy('4k3/8/8/8/8/2p5/3Q4/5K2 w - - 0 20');
    expect(signs(pawn, quiet(pawn, 'f1', 'e2'), 'cover', 'gather')).toEqual(['cover', 'gather']);
    expect(signs(pawn, quiet(pawn, 'f1', 'e1'), 'cover', 'gather')).toEqual([]);
    const rook = mercy('4k3/8/8/8/3r4/8/3Q4/5K2 w - - 0 20');
    expect(signs(rook, quiet(rook, 'f1', 'e2'), 'cover')).toEqual([]);
    const capture = mercy('4k3/8/8/8/8/8/3r4/4K3 w - - 0 20');
    expect(signs(capture, quiet(capture, 'e1', 'd2'), 'touch')).toEqual(['touch']);
    const enemy = mercy('8/8/8/8/8/4k3/8/4K3 b - - 0 20');
    expect(quiet(enemy, 'e3', 'e2')).toBeUndefined();
    expect(quiet(enemy, 'e3', 'd2')).toBeUndefined();
    expect(quiet(enemy, 'e3', 'e4')).toBeDefined();
  });
  it('only rewards a Darkness pawn for facing a piece it could capture', () => {
    const face = (fen: string, old = false) => {
      const g = at(fen, 'Darkness', {
        kings: [{ king: 'Shadow', power: 'Darkness' }, { king: 'Spirit', power: 'Mercy' }],
        mercyCaptures: !old, mercyAuraPawns: !old, mercyAuraOrtho: !old, mercyAuraPawnsTake: true,
      });
      return signs(g, quiet(g, 'd2', 'e3'), 'face');
    };
    const beside = '8/8/8/4k3/4p3/8/3P4/K7 w - - 0 20';
    expect(face(beside)).toEqual([]);
    expect(face(beside, true)).toEqual(['face']);
    expect(face('8/8/8/3k4/4p3/8/3P4/K7 w - - 0 20')).toEqual(['face']);
    expect(face('7k/8/8/8/4pb2/8/3P4/2K1R3 w - - 0 20')).toEqual([]); // The Bishop pins the pawn after d2-e3.
  });
  it('sees a line through his own pawn, and people who come beside the king', () => {
    const l = at('3nk3/8/8/3P4/8/8/8/K6R w - - 0 20', 'Leap'); expect(signs(l, quiet(l, 'h1', 'd1'), 'aim')).toEqual(['aim']); expect(signs(l, quiet(l, 'h1', 'c1'), 'aim')).toEqual([]);
    const h = at('4k3/8/8/8/8/8/8/3K3R w - - 0 20', 'HolyLight'); expect(signs(h, quiet(h, 'h1', 'e1'), 'gather')).toEqual(['gather']); expect(signs(h, quiet(h, 'h1', 'h2'), 'gather')).toEqual([]);
    const away = at('4k3/8/8/8/8/8/8/3KR3 w - - 0 20', 'HolyLight'); expect(signs(away, quiet(away, 'e1', 'h1'), 'gather', 'scatter')).toEqual(['scatter']);
    const c = at('4k3/8/8/8/3r4/8/3Q4/5K2 w - - 0 20', 'HolyLight'); // the Rook attacks the Queen: he steps beside her, not only near
    expect(signs(c, quiet(c, 'f1', 'e2'), 'cover')).toEqual(['cover']); expect(signs(c, quiet(c, 'f1', 'e1'), 'cover')).toEqual([]); expect(signs(c, quiet(c, 'f1', 'g1'), 'cover')).toEqual([]);
    const old = { mercyCaptures: false, mercyAuraPawns: false, mercyAuraOrtho: false, mercyAuraPawnsTake: true };
    const m = at('4k3/8/8/8/3r4/8/3Q4/5K2 w - - 0 20', 'Mercy', old); // his people stand on all eight sides
    expect(signs(m, quiet(m, 'f1', 'e1'), 'cover')).toEqual(['cover']); expect(signs(m, quiet(m, 'f1', 'g1'), 'cover')).toEqual([]);
    const p = at('4k3/8/8/8/3r4/2p5/3Q4/5K2 w - - 0 20', 'Mercy', old); expect(signs(p, quiet(p, 'f1', 'e1'), 'cover')).toEqual([]); // but not from pawns
  });
});

describe('the search', () => {
  const plan = (g: Game, on: boolean) => { const { timeMs: _t, ...rest } = gameBotOptions(g, 'casual') as any; return on ? withTemper(rest) : rest; };
  it('asks for the moment only with the switch, and gives back the true score', () => {
    const g = at('4k3/8/2n5/4r3/8/8/PPP5/4RK2 w - - 0 20', 'IceWall'), r = searchOwned({}, g.rules, g.pos, plan(g, true) as any);
    const same = search(g.pos, { maxDepth: r.depth, rootMoves: [legalBotMove(g, r.move)!], candidates: { k: 1, margin: 0, skill: 'casual', seed: 1, king: 'Frost' } });
    expect(Math.abs(r.score - same.score)).toBeLessThanOrEqual(1);
  });
  it('brings the lost Rook back at home when waiting would cost more than a pawn by his own search', () => {
    const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Stratus', power: 'Sacrifice' }, null] });
    g.load(g.context.fromFen('7k/8/8/Pr6/8/8/P7/K7 w - - 0 20 lR')); setRules(g.rules);
    expect(legalBotMove(g, searchOwned({}, g.rules, g.pos, plan(g, true) as any).move)!.power).toBe('sacrifice');
  });
  it('gives the first score back without the moment too', () => {
    const g = at('7k/8/8/3n4/8/8/3P4/3RK3 w - - 0 16', 'Leap'), r: any = searchOwned({}, g.rules, g.pos, plan(g, true) as any);
    expect(r.move.power).toBe('leap'); expect(r.shortlist.principalScore).toBe(r.score);
  });
  it('counts the size of a planned mistake without the price of waiting', () => {
    const g = new Game('BKGRQRLN', { ...POWERS_BALANCED, iceWallUses: 1, kings: [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Frost', power: 'IceWall' }] });
    g.load(g.context.fromFen('bk1rqrln/2g5/ppp3pp/3pBp2/5P2/1P2Q1NP/P1PP1LP1/1KGR1R2 b - - 3 13')); setRules(g.rules);
    for (let seed = 1; seed <= 24; seed++) {
      const o: any = withTemper(gameBotOptions(g, 'beginner')); delete o.timeMs; o.maxDepth ??= 2; o.candidates = { ...o.candidates, gentle: true, seed };
      const r: any = searchOwned({}, g.rules, g.pos, o); expect(r.shortlist.principalScore - r.score, `seed ${seed}`).toBeLessThan(350);
    }
  }, 30_000); // Each of the 24 seeds searches the entire position.
  it('and so at Focused', () => {
    const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Frost', power: 'Freeze' }] });
    g.load(g.context.fromFen('mmrlb1kn/3pgppp/2p1p3/1p6/8/L3P1N1/PP1P1PPP/MMR1BGK1 b - - 1 7')); setRules(g.rules);
    for (const seed of [7, 19, 35, 39, 45, 46]) { // the draws that went over the limit before
      const o: any = withTemper(gameBotOptions(g, 'casual')); delete o.timeMs; o.maxDepth ??= 2; o.candidates = { ...o.candidates, seed };
      const r: any = searchOwned({}, g.rules, g.pos, o); expect(r.shortlist.principalScore - r.score, `seed ${seed}`).toBeLessThan(150);
    }
  });
  it('and never adds the price of waiting to a mistake', () => {
    for (const [white, black, fen, seed] of [['Flight', 'Sacrifice', 'sabk1onn/pppppppp/8/8/8/7P/PPPPPPOP/SABK2NN b - - 0 4 lLl', 3523822135], ['Strike', 'Haste', 'ba1k1r2/p1pp2pq/1pa2p1p/4p3/3ANo2/1P1P1P2/P1P1PPQP/BA1K1R2 w - - 0 15', 1077842101]] as const) {
      const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: kingOf(white), power: white }, { king: kingOf(black), power: black }] }); g.load(g.context.fromFen(fen)); setRules(g.rules);
      const o: any = withTemper(gameBotOptions(g, 'casual')); delete o.timeMs; o.maxDepth ??= 2; o.candidates = { ...o.candidates, seed };
      const { temper: _t, ...plain } = o.candidates, alone = (m: any) => (searchOwned({}, g.rules, g.pos, { ...o, rootMoves: [m], candidates: { ...plain, k: 1, margin: 0 } }) as any).score;
      const best = (searchOwned({}, g.rules, g.pos, { ...o, candidates: plain }) as any).shortlist.principalMove, r: any = searchOwned({}, g.rules, g.pos, o);
      expect(alone(best) - alone(r.move), white).toBeLessThan(150);
    }
  });
  it('leaves the plan of today untouched with the powers that wait', () => {
    for (const power of ['DeathTouch', 'HolyLight', 'Mercy', 'Darkness'] as const) for (const skill of ['beginner', 'casual', 'club'] as const) {
      const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: kingOf(power), power }] }); g.play(quiet(g, 'e2', 'e4'));
      const plain = gameBotOptions(g, skill), own = withMemory(withTemper(plain, { from: parseSq('e2'), to: parseSq('e4') }), g);
      if (AS_TODAY.has(power)) expect(own, power).toEqual(plain); else expect((own as any).candidates.temper, power).toBe(true);
    }
    expect(AS_TODAY.has('DeathTouch')).toBe(true);
  });
  it('Friendly does not forget what he froze, and remembers nothing else', () => {
    const waits = (AS_TODAY as Set<PowerName>).delete('Freeze'); if (waits) onTestFinished(() => { (AS_TODAY as Set<PowerName>).add('Freeze'); }); // the memory itself, with or without Freeze on that list
    const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] }); g.load(g.context.fromFen('4k3/p7/8/4r3/8/6P1/8/4RK2 w - - 0 20')); setRules(g.rules);
    expect(followUps(g)).toEqual([]); g.play(use(g, 'e5')); expect(followUps(g).map(m => m.captures[0])).toEqual([parseSq('e5')]);
    g.play(quiet(g, 'g3', 'g4')); expect(followUps(g)).toEqual([]); g.play(quiet(g, 'a7', 'a6')); expect(followUps(g).map(m => m.captures[0])).toEqual([parseSq('e5')]);
    const blind = { ...withTemper(gameBotOptions(g, 'beginner')), rootMoves: g.legal.filter(m => !m.captures.length) } as any; blind.candidates = { ...blind.candidates, gentle: true };
    const kept = withMemory(blind, g) as any; expect(kept.rootMoves.some((m: Move) => m.captures.includes(parseSq('e5')))).toBe(true); expect(kept.candidates).not.toHaveProperty('gentle');
    g.play(quiet(g, 'g4', 'g5')); g.play(quiet(g, 'a6', 'a5')); expect(followUps(g)).toEqual([]);
    const later = withMemory(blind, g) as any; expect(later.candidates.gentle).toBe(true); expect(later.candidates.careless).toBe(POWER_PLAY.Freeze!.careless);
  });
  it('Frost and Earth capture back before they follow their style', () => {
    for (const [king, power] of [['Frost', 'IceWall'], ['Mud', 'March']] as const) for (const skill of ['beginner', 'casual'] as const) {
      const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king, power }] }); g.load(g.context.fromFen('4k3/2p5/3p4/8/8/8/3R4/4K3 w - - 0 20')); // no `setRules` here: the page has none
      const plan = () => withMemory(withTemper(gameBotOptions(g, skill)), g) as any;
      g.play(quiet(g, 'd2', 'd6')); expect(capturesBack(g)).toBe(true); expect(plan().candidates).toBeUndefined();
      const o = plan(); delete o.timeMs; o.maxDepth ??= 2; expect(g.context.toLan(g.pos, legalBotMove(g, searchOwned({}, g.rules, g.pos, o).move)!)).toBe('c7xd6');
      g.play(quiet(g, 'c7', 'd6')); g.play(quiet(g, 'e1', 'e2')); expect(capturesBack(g)).toBe(false); expect(plan().candidates.temper).toBe(true);
    }
  });
  it('and Fierce, who sees it by himself, keeps his style', () => {
    const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'IceWall' }] }); g.load(g.context.fromFen('4k3/2p5/3p4/8/8/8/3R4/4K3 w - - 0 20')); g.play(quiet(g, 'd2', 'd6'));
    expect((withMemory(withTemper(gameBotOptions(g, 'club')), g) as any).candidates.temper).toBe(true);
  });
  it('knows his power from the match, not from the rules that happen to be set', () => {
    const board = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3N4/2N1B3/PPP1BPPP/R2Q1RK1 w - - 6 11';
    for (const [king, power] of [['Frost', 'Freeze'], ['Frost', 'IceWall'], ['Mud', 'March'], ['Mud', 'Leap']] as const) {
      const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king, power }, { king: 'Shadow', power: 'Darkness' }] }); g.load(g.context.fromFen(board)); setRules({ ...POWERS_BALANCED, kings: [null, null] });
      const c = (withMemory(withTemper(gameBotOptions(g, 'beginner')), g) as any).candidates; expect(c.careless, power).toBe(POWER_PLAY[power]!.careless); expect(c.margin).toBe(c.careless);
    }
    // A pawn of the Darkness King guards straight ahead, so the Queen does not capture the Knight there.
    const g = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, { king: 'Shadow', power: 'Darkness' }] }); g.load(g.context.fromFen('3qk3/2n5/3p4/3P4/8/8/3Q4/4K3 b - - 0 20')); g.play(quiet(g, 'c7', 'd5'));
    expect((withMemory(withTemper(gameBotOptions(g, 'beginner')), g) as any).candidates).toBeDefined();
  });
  it('plays a mate in one, also when his kind of use is there', () => {
    const g = at('7k/8/6K1/3p4/4n3/1ppp2pp/8/R3R3 w - - 0 20', 'Freeze');
    for (const skill of ['beginner', 'casual', 'club'] as const) {
      const o: any = withTemper(gameBotOptions(g, skill)); delete o.timeMs; o.maxDepth ??= 2;
      expect(g.context.status(g.context.makeMove(g.pos, legalBotMove(g, searchOwned({}, g.rules, g.pos, o).move)!)), skill).toBe('checkmate');
    }
  });
});
