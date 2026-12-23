import { describe, expect, it } from 'vitest';
import { A, B, G, K, L, M, N, O, P, Q, R, S, T, type Move, type PieceType, type Position } from '../../rules/engine';
import { DEFAULT_PAPER_TIMELINES } from './vfx/PaperVfx';
import { FEEL, FEEL_PORT } from './feel-mix';
import {
  CapturePlans, sameLineup, CHECKMATE_DESIGNS, FLAT_LEAN, KING_FALL_MS, PIECE_CHOREOGRAPHY, PIECE_NAMES, SWAP_ARC, TIMING, beastComboChoreography, checkmateVfxId, facingFor, pieceNameOf, planCheckmateBow, planMoveBeatSheet,
  resolveStrikeVfx, type BeatName, type BeatStep, type MoveBeatSheet, type PieceName,
} from './PaperCombat';

const sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
const white = (t: PieceType) => t, black = (t: PieceType) => t | 16;
function position(pieces: Record<string, number>, turn: 0 | 1 = 0): Position {
  const board = new Uint8Array(64);
  for (const [name, v] of Object.entries(pieces)) board[sq(name)] = v;
  return { board, turn, halfmove: 0, ply: 0 } as Position;
}

it('only reuses the figures of an unchanged position on the same turn', () => {
  const a = position({ d4:white(S), e5:black(P) });
  expect(sameLineup(null,a)).toBe(false);
  expect(sameLineup(a,structuredClone(a))).toBe(true);
  expect(sameLineup(a,{...a,ply:2})).toBe(false);
  expect(sameLineup(a,{...a,turn:1})).toBe(false);
  expect(sameLineup(a,{...a,marks:[{sq:27,left:1},undefined]})).toBe(false);
  expect(sameLineup(a,{...a,used:[1,0]})).toBe(false);
  expect(sameLineup(a,{...a,beastRun:{sq:27,count:1}})).toBe(false);
  expect(sameLineup(a,position({ d4:white(S), e5:black(B) }))).toBe(false);
});
const mv = (from: string, to: string, extra: Partial<Move> = {}): Move => ({ from: sq(from), to: sq(to), captures: [], ...extra });
const KINGS = ['spirit', 'shadow'] as const;
const plan = (before: Position, move: Move, flipped = false) => planMoveBeatSheet(before, move, flipped, KINGS);
const kinds = (s: MoveBeatSheet) => s.steps.map(x => x.kind);
const names = (s: BeatStep) => s.beats.map(b => b.name);
const step = <K extends BeatStep['kind']>(s: MoveBeatSheet, kind: K) => s.steps.find(x => x.kind === kind) as Extract<BeatStep, { kind: K }>;

/** Beats keep their order in time and the sheet's total covers every beat. */
function wellTimed(s: MoveBeatSheet) {
  for (const st of s.steps) for (const b of st.beats) {
    expect(b.atMs).toBeGreaterThanOrEqual(st.atMs);
    expect(b.atMs + b.durMs).toBeLessThanOrEqual(s.totalMs + 1e-9);
  }
  for (let i = 1; i < s.steps.length; i++) expect(s.steps[i].atMs).toBeGreaterThanOrEqual(s.steps[i - 1].atMs);
}

const CODES: Record<PieceName, PieceType> = { king: K, queen: Q, rook: R, bishop: B, knight: N, pawn: P, archer: A, beast: S, paladin: L, ogre: O, maester: M, guard: G };

describe('preparing captures', () => {
  it('reuses only the selected attack and direction, never the extra beats of a power or a chain', () => {
    const prepared = new CapturePlans();
    for (const code of [white(S), black(A), white(Q)]) {
      const before = position({ d4:code, e5:code === black(A) ? white(P) : black(P) });
      const move = mv('d4',code === black(A) ? 'd4' : 'e5',{captures:[sq('e5')]});
      expect(prepared.read(before,move,false)).toBeUndefined();
      prepared.prepare(before,move.from,sq('e5'),false,KINGS);
      const sheet = prepared.read(before,move,false);
      expect(sheet).toEqual(plan(before,move));
      expect(prepared.read(before,move,false)).toBe(sheet);
      expect(prepared.read(before,move,true)).toBeUndefined();
      expect(prepared.read(before,{ ...move, power:'strike' },false)).toBeUndefined();
      expect(prepared.read(before,{ ...move, selfRemove:true },false)).toBeUndefined();
      expect(prepared.read(before,{ ...move, captures:[sq('e5'),sq('f6')] },false)).toBeUndefined();
      expect(prepared.read(before,{ ...move, to:sq('a4') },false)).toBeUndefined();
    }
  });
});

describe('PIECE_CHOREOGRAPHY', () => {
  it('covers all twelve pieces', () => {
    expect(Object.keys(PIECE_CHOREOGRAPHY).sort()).toEqual([...PIECE_NAMES].sort());
    expect(PIECE_NAMES).toHaveLength(12);
  });

  it.each([['knight', FEEL.capture.hop], ['paladin', FEEL.paladin.hop], ['beast', 0.48], ['king', 0], ['queen', 0], ['rook', 0], ['bishop', 0], ['pawn', 0], ['archer', 0], ['ogre', 0], ['maester', 0], ['guard', 0]] as [PieceName, number][])(
    '%s leaps %s tiles high', (piece, hop) => expect(PIECE_CHOREOGRAPHY[piece].hopRatio).toBe(hop));

  it.each([
    ['archer', 'paper-shot'], ['beast', 'beast-maul'], ['ogre', 'ogre-slam'], ['paladin', 'paladin-lance'], ['queen', 'queen-sweep'], ['knight', 'knight-impact'],
    ['rook', 'rook-ram'], ['bishop', 'bishop-arc'], ['guard', 'guard-bash'], ['maester', 'maester-chime'], ['king', 'king-strike'], ['pawn', 'paper-lunge'],
  ] as [PieceName, string][])('%s strikes with %s', (piece, vfx) => expect(PIECE_CHOREOGRAPHY[piece].strikeVfx).toBe(vfx));

  it('throws landing dust for the heavy and leaping pieces only', () => {
    expect(PIECE_NAMES.filter(p => PIECE_CHOREOGRAPHY[p].landingDust).sort()).toEqual(['beast', 'guard', 'knight', 'ogre', 'paladin']);
  });

  it('kicks the board hardest for the ogre, then the rook, then the knight', () => {
    expect(PIECE_CHOREOGRAPHY.ogre.recoilKick).toBe(0.18);
    expect(PIECE_CHOREOGRAPHY.rook.recoilKick).toBe(0.12);
    expect(PIECE_CHOREOGRAPHY.knight.recoilKick).toBe(0.08);
    for (const p of PIECE_NAMES) expect(PIECE_CHOREOGRAPHY[p].recoilKick).toBeLessThanOrEqual(0.18);
  });

  it('keeps stride and stop-short sane; only the archer strikes from home', () => {
    for (const p of PIECE_NAMES) {
      const c = PIECE_CHOREOGRAPHY[p];
      expect(c.strideScale).toBeGreaterThan(0.5); expect(c.strideScale).toBeLessThan(1.5);
      if (p === 'archer') expect(c.stopShortRatio).toBe(0);
      else { expect(c.stopShortRatio).toBeGreaterThan(0.5); expect(c.stopShortRatio).toBeLessThan(1); }
    }
    expect(PIECE_NAMES.filter(p => PIECE_CHOREOGRAPHY[p].ranged)).toEqual(['archer']);
  });

  it.each([
    ['pawn', 0, 0.15], ['knight', FEEL.capture.hitStopMs, FEEL.capture.thump], ['archer', FEEL.archer.hitStopMs, FEEL.archer.thump],
    ['beast', 55, 0.55], ['ogre', FEEL.ogre.hitStopMs, FEEL.ogre.thump], ['paladin', FEEL.paladin.hitStopMs, FEEL.paladin.thump],
    ['king', FEEL['power-shadow'].hitStopMs, 0.9],
  ] as [PieceName, number, number][])(
    '%s holds the hit %s ms and thumps the camera %s', (piece, ms, thump) => {
      expect(PIECE_CHOREOGRAPHY[piece].hitStopMs).toBe(ms);
      expect(PIECE_CHOREOGRAPHY[piece].cameraThump).toBe(thump);
    });

  it('keeps every hit-stop in the 0-100 ms window and every thump in 0..1.5; the king hits hardest, the pawn least', () => {
    for (const p of PIECE_NAMES) {
      const c = PIECE_CHOREOGRAPHY[p];
      expect(c.hitStopMs).toBeGreaterThanOrEqual(0); expect(c.hitStopMs).toBeLessThanOrEqual(100);
      expect(c.cameraThump).toBeGreaterThan(0); expect(c.cameraThump).toBeLessThanOrEqual(1.5);
      expect(c.cameraThump).toBeLessThanOrEqual(PIECE_CHOREOGRAPHY.king.cameraThump);
      expect(c.cameraThump).toBeGreaterThanOrEqual(PIECE_CHOREOGRAPHY.pawn.cameraThump);
    }
    expect(PIECE_NAMES.filter(p => PIECE_CHOREOGRAPHY[p].cameraThump > PIECE_CHOREOGRAPHY.ogre.cameraThump).sort()).toEqual(['king', 'paladin']);
  });

  it('names piece codes, with art-less types moving as a pawn', () => {
    for (const p of PIECE_NAMES) { expect(pieceNameOf(CODES[p])).toBe(p); expect(pieceNameOf(black(CODES[p]))).toBe(p); }
    expect(pieceNameOf(T)).toBe('pawn');
  });
});

describe('beastComboChoreography', () => {
  const [h0, h1, h2] = FEEL_PORT.beast.hitStopMs;
  const [t0, t1, t2] = FEEL_PORT.beast.cameraThump;
  it.each([
    [0, 'beast-maul', h0, t0, 1.0], [1, 'beast-maul-2', h1, t1, 1.3], [2, 'beast-maul-3', h2, t2, 1.65], [5, 'beast-maul-3', h2, t2, 1.65],
  ] as const)('victim %s plays %s, holds %s ms, thumps %s, recoils x%s', (i, vfx, ms, thump, recoil) => {
    expect(beastComboChoreography(i)).toEqual({ vfx, hitStopMs: ms, cameraThump: thump, recoilScale: recoil });
  });
  it('clamps odd indexes to a tier, and hands out a copy', () => {
    expect(beastComboChoreography(-3).vfx).toBe('beast-maul');
    expect(beastComboChoreography(1.7).vfx).toBe('beast-maul-2');
    expect(beastComboChoreography(Number.NaN).vfx).toBe('beast-maul');
    expect(beastComboChoreography(Infinity).vfx).toBe('beast-maul');
    const a = beastComboChoreography(0); a.hitStopMs = 90;
    expect(beastComboChoreography(0).hitStopMs).toBe(h0);
  });
  it('ships every tier as a registered timeline', () => {
    const shipped = new Set(DEFAULT_PAPER_TIMELINES.map(t => t.id));
    for (const i of [0, 1, 2]) expect(shipped.has(beastComboChoreography(i).vfx)).toBe(true);
  });
});

describe('resolveStrikeVfx', () => {
  const shipped = DEFAULT_PAPER_TIMELINES.map(t => t.id);
  it('falls back to the shipped lunge or shot when a piece timeline is not registered', () => {
    expect(shipped).toEqual(expect.arrayContaining(['paper-lunge', 'paper-shot']));
    expect(resolveStrikeVfx('ogre', ['paper-lunge', 'paper-shot'])).toBe('paper-lunge');
    expect(resolveStrikeVfx('archer', [])).toBe('paper-shot');
    for (const p of PIECE_NAMES) expect(['paper-lunge', 'paper-shot', PIECE_CHOREOGRAPHY[p].strikeVfx]).toContain(resolveStrikeVfx(p, shipped));
  });
  it('plays the piece timeline once registered (a list or a test)', () => {
    expect(resolveStrikeVfx('ogre', ['ogre-slam'])).toBe('ogre-slam');
    expect(resolveStrikeVfx('rook', id => id === 'rook-ram')).toBe('rook-ram');
  });
});

describe('planMoveBeatSheet: every piece', () => {
  it.each(PIECE_NAMES.filter(p => p !== 'king'))('%s makes a quiet move and a melee capture', piece => {
    const code = CODES[piece];
    const quiet = plan(position({ d4: white(code) }), mv('d4', 'd6'));
    expect(quiet.piece).toBe(piece);
    expect(kinds(quiet)).toEqual(['quiet-move']);
    const q = step(quiet, 'quiet-move');
    expect(q.hop).toBe(PIECE_CHOREOGRAPHY[piece].hopRatio);
    expect(names(q)[0]).toBe('turn');
    expect(names(q).at(-1)).toBe('turn-back');
    expect(names(q)).toContain(PIECE_CHOREOGRAPHY[piece].hopRatio > 0 ? 'leap' : 'travel');
    expect(names(q).includes('dust')).toBe(PIECE_CHOREOGRAPHY[piece].landingDust);
    wellTimed(quiet);

    const take = plan(position({ d4: white(code), d6: black(P) }), mv('d4', piece === 'archer' ? 'd4' : 'd6', { captures: [sq('d6')] }));
    if (piece === 'archer') { expect(kinds(take)).toEqual(['ranged-capture']); return; }
    expect(kinds(take)).toEqual(['melee-capture']);
    const m = step(take, 'melee-capture');
    expect(m.vfx).toBe(PIECE_CHOREOGRAPHY[piece].strikeVfx);
    const travel = m.beats.find(b => b.name === 'travel' || b.name === 'leap')!;
    expect(travel.stopShort).toBe(PIECE_CHOREOGRAPHY[piece].stopShortRatio);   // two squares away: it walks up first
    const order = (['strike', 'contact', 'recover', 'step-in', 'turn-back'] as BeatName[]).map(n => names(m).indexOf(n));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(m.beats.find(b => b.name === 'contact')!.recoil).toBe(PIECE_CHOREOGRAPHY[piece].recoilKick);
    const hit = m.beats.find(b => b.name === 'contact')!, tier = piece === 'beast' ? beastComboChoreography(0) : null;
    expect(hit.hitStopMs).toBe(tier?.hitStopMs ?? PIECE_CHOREOGRAPHY[piece].hitStopMs);
    expect(hit.thump).toBe(tier?.cameraThump ?? PIECE_CHOREOGRAPHY[piece].cameraThump);
    expect(m.beats.find(b => b.name === 'fall')!.square).toBe(sq('d6'));
    wellTimed(take);
  });

  it('a king takes the king-<design> character and strikes with king-strike', () => {
    const s = plan(position({ e4: black(K), e5: white(P) }, 1), mv('e4', 'e5', { captures: [sq('e5')] }));
    expect(s.character).toBe('king-shadow');
    expect(s.army).toBe('black');
    expect(step(s, 'melee-capture').vfx).toBe('king-strike');
    // adjacent: it turns and strikes, no walk-up
    expect(names(step(s, 'melee-capture'))).not.toContain('travel');
  });

  it('a knight leaps with a high arc and lands in dust', () => {
    const s = plan(position({ b1: white(N) }), mv('b1', 'c3'));
    const q = step(s, 'quiet-move');
    expect(q.beats.find(b => b.name === 'leap')!.hop).toBe(FEEL.capture.hop);
    expect(q.beats.find(b => b.name === 'leap')!.durMs).toBe(TIMING.leap);
    expect(q.landingDust).toBe(true);
  });

  it('faces as the view sees the board, flipped or not', () => {
    const s = plan(position({ d4: white(R) }), mv('d4', 'd6'));
    expect(s.facing).toBe(facingFor(sq('d4'), sq('d6'), false));
    expect(facingFor(sq('d4'), sq('d6'), false)).not.toBe(facingFor(sq('d4'), sq('d6'), true));
  });
});

describe('planMoveBeatSheet: special moves', () => {
  it('castles: king and rook glide at once', () => {
    const s = plan(position({ e1: white(K), h1: white(R) }), mv('e1', 'g1', { castle: { from: sq('h1'), to: sq('f1') } }));
    expect(kinds(s)).toEqual(['castle']);
    const c = step(s, 'castle');
    expect(c.king).toMatchObject({ from: sq('e1'), to: sq('g1') });
    expect(c.rook).toMatchObject({ from: sq('h1'), to: sq('f1') });
    expect(c.beats.every(b => b.atMs === c.atMs && b.durMs === TIMING.castle)).toBe(true);
  });

  it('swaps a maester and a friend on opposed arcs at two heights', () => {
    const s = plan(position({ c1: white(M), f4: white(R) }), mv('c1', 'f4', { swap: true }));
    expect(kinds(s)).toEqual(['swap']);
    const w = step(s, 'swap');
    expect(w.mover).toMatchObject({ from: sq('c1'), to: sq('f4'), hop: SWAP_ARC.high });
    expect(w.other).toMatchObject({ from: sq('f4'), to: sq('c1'), hop: SWAP_ARC.low });
    expect(w.mover.hop).toBeGreaterThan(w.other.hop);
    expect(Math.sign(w.mover.bow)).toBe(-Math.sign(w.other.bow));
    expect(w.beats[1].piece).toBe('rook');
  });

  it('plays a skylift card as the same swap', () => {
    const s = plan(position({ a1: white(N), h1: white(B) }), mv('a1', 'h1', { swap: true, power: 'skylift' }));
    expect(kinds(s)).toEqual(['swap']);
    expect(s.burst).toBe(true);
  });

  it('shoves with the ogre: approach, slam, the victim slides in dust, then the ogre steps in', () => {
    const before = position({ d4: white(O), d5: black(B) });
    const push = plan(before, mv('d4', 'd5', { shove: { from: sq('d5'), to: sq('d6') } }));
    expect(kinds(push)).toEqual(['shove']);
    const sh = step(push, 'shove');
    expect(sh).toMatchObject({ vfx: 'ogre-slam', recoil: 0.18, advance: true, victim: { from: sq('d5'), to: sq('d6') } });
    expect(sh.beats.find(b => b.name === 'contact')).toMatchObject({ hitStopMs: FEEL.ogre.hitStopMs, thump: FEEL.ogre.thump });
    const order = (['turn', 'wind-up', 'contact', 'slide', 'step-in', 'turn-back'] as BeatName[]).map(n => names(sh).indexOf(n));
    expect(order.every(i => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(sh.beats.find(b => b.name === 'slide')!.piece).toBe('bishop');
    expect(sh.beats.find(b => b.name === 'dust')!.square).toBe(sq('d6'));
    // 'repel': the ogre stays home
    const repel = step(plan(before, mv('d4', 'd4', { shove: { from: sq('d5'), to: sq('d6') } })), 'shove');
    expect(repel.advance).toBe(false);
    expect(names(repel)).not.toContain('step-in');
  });

  it('shoots with the archer: draw, arrow flight, contact, fall; the archer stays', () => {
    const s = plan(position({ b2: white(A), e5: black(N) }), mv('b2', 'b2', { captures: [sq('e5')] }));
    expect(kinds(s)).toEqual(['ranged-capture']);
    const r = step(s, 'ranged-capture');
    expect(r.vfx).toBe('paper-shot');
    expect(names(r)).toEqual(['turn', 'wind-up', 'shot', 'contact', 'fall', 'turn-back']);
    expect(names(r)).not.toContain('travel');
    wellTimed(s);
  });

  it('chains a beast through two victims and settles on the last', () => {
    const s = plan(position({ c3: white(S), d4: black(P), f4: black(N) }), mv('c3', 'f4', { captures: [sq('d4'), sq('f4')] }));
    expect(kinds(s)).toEqual(['multi-capture']);
    const ch = step(s, 'multi-capture');
    expect(ch.victims).toEqual([sq('d4'), sq('f4')]);
    expect(ch.beats.filter(b => b.name === 'contact').map(b => b.square)).toEqual([sq('d4'), sq('f4')]);
    expect(ch.beats.filter(b => b.name === 'fall').map(b => b.square)).toEqual([sq('d4'), sq('f4')]);
    // each victim escalates the maul: tier 1 then tier 2, a longer hold, a harder thump and recoil
    const contacts = ch.beats.filter(b => b.name === 'contact');
    expect(contacts.map(b => b.vfx)).toEqual(['beast-maul', 'beast-maul-2']);
    expect(contacts.map(b => b.hitStopMs)).toEqual([FEEL_PORT.beast.hitStopMs[0], FEEL_PORT.beast.hitStopMs[1]]);
    expect(contacts.map(b => b.thump)).toEqual([FEEL_PORT.beast.cameraThump[0], FEEL_PORT.beast.cameraThump[1]]);
    expect(contacts[1].recoil!).toBeCloseTo(PIECE_CHOREOGRAPHY.beast.recoilKick * 1.3);
    expect(ch.beats.filter(b => b.name === 'strike').map(b => b.vfx)).toEqual(['beast-maul', 'beast-maul-2']);
    const pivot = ch.beats.find(b => b.name === 'pivot')!;
    expect(pivot.square).toBe(sq('d4'));
    expect(pivot.atMs).toBeGreaterThan(ch.beats.find(b => b.name === 'contact')!.atMs);
    // d4 -> f4 is two squares: the beast leaps up to stop short of its second victim
    expect(ch.beats.filter(b => b.name === 'leap').at(-1)).toMatchObject({ square: sq('f4'), hop: 0.48, stopShort: 0.9 });
    expect(names(ch).at(-1)).toBe('turn-back');
    wellTimed(s);
  });

  it('drops a guard from beside the board with a rise and a puff', () => {
    const s = plan(position({}), mv('c2', 'c2', { drop: G }));
    expect(kinds(s)).toEqual(['drop']);
    expect(s.piece).toBe('guard');
    expect(step(s, 'drop')).toMatchObject({ square: sq('c2'), piece: 'guard' });
    expect(names(step(s, 'drop'))).toEqual(['rise', 'dust']);
    const two = plan(position({}), mv('c3', 'c3', { drop: P, drop2: sq('d3'), power: 'spawn2' }));
    expect(two.steps.map(x => (x as { square: number }).square)).toEqual([sq('c3'), sq('d3')]);
  });

  it('promotes a pawn: arrival, then a 3-beat accordion pop and a gold star burst', () => {
    const s = plan(position({ e7: white(P) }), mv('e7', 'e8', { promo: Q }));
    expect(kinds(s)).toEqual(['quiet-move', 'promote']);
    const pr = step(s, 'promote');
    expect(pr).toMatchObject({ square: sq('e8'), from: 'pawn', to: 'queen', folds: 3 });
    expect(names(pr)).toEqual(['fold', 'art-swap', 'pop', 'star-burst']);
    expect(pr.atMs).toBeGreaterThanOrEqual(step(s, 'quiet-move').atMs + step(s, 'quiet-move').durMs);
    // a capture that promotes strikes first
    const take = plan(position({ e7: white(P), d8: black(R) }), mv('e7', 'd8', { captures: [sq('d8')], promo: N }));
    expect(kinds(take)).toEqual(['melee-capture', 'promote']);
    // power Sacrifice: a pawn becomes a lost piece on its square
    expect(kinds(plan(position({ c4: white(P) }), mv('c4', 'c4', { power: 'sacrifice', promo: R })))).toEqual(['promote']);
  });

  it("folds a paladin away after its strike when it leaves the board", () => {
    const s = plan(position({ d4: white(L), e6: black(Q) }), mv('d4', 'e6', { captures: [sq('e6')], selfRemove: true }));
    expect(kinds(s)).toEqual(['melee-capture', 'sacrifice']);
    expect(step(s, 'melee-capture').vfx).toBe('paladin-lance');
    const sc = step(s, 'sacrifice');
    expect(sc.square).toBe(sq('e6'));
    expect(names(sc)).toEqual(['flash', 'fold-away']);
    expect(sc.colors).toHaveLength(2);
    expect(s.totalMs).toBe(sc.atMs + sc.durMs);
  });

  it('slides each Earth Quake push one square, nearest first, staggered', () => {
    const s = plan(position({ d4: white(K), d5: black(P), f4: white(N), d2: black(B) }),
      mv('d4', 'd4', { power: 'quake', pushes: [{ from: sq('f4'), to: sq('g4') }, { from: sq('d5'), to: sq('d6') }] }));
    expect(kinds(s)).toEqual(['pushes']);
    const p = step(s, 'pushes');
    expect(p.slides.map(x => x.from)).toEqual([sq('d5'), sq('f4')]);
    expect(p.slides.map(x => x.delayMs)).toEqual([0, TIMING.pushStagger]);
    expect(p.beats.filter(b => b.name === 'slide').map(b => b.piece)).toEqual(['pawn', 'knight']);
    expect(s.totalMs).toBe(TIMING.push + TIMING.pushStagger);
    expect(s.burst).toBe(true);
  });

  it('plays a power that changes no square as its burst only', () => {
    const s = plan(position({ c5: black(R) }, 0), mv('c5', 'c5', { power: 'freeze' }));
    expect(kinds(s)).toEqual(['power-burst']);
    expect(s.totalMs).toBe(TIMING.burst);
  });

  it('a strike that takes without moving stays home', () => {
    const s = plan(position({ b2: white(N), b6: black(R) }), mv('b2', 'b2', { captures: [sq('b6')], power: 'strike' }));
    const m = step(s, 'melee-capture');
    expect(names(m)).not.toContain('step-in');
  });
});

describe('planCheckmateBow', () => {
  it.each(['spirit', 'shadow', 'frost', 'flame', 'stratus'])('%s bows, falls flat and sheds crown paper', design => {
    const b = planCheckmateBow(design);
    expect(b.fallAngle).toBe(FLAT_LEAN);
    expect(b.fallMs).toBe(KING_FALL_MS);
    expect(b.bowAngle).toBeGreaterThan(0); expect(b.bowAngle).toBeLessThan(b.fallAngle);
    expect(b.crownFlutter?.pieces).toBeGreaterThan(0);
    expect(b.crownFlutter?.colors.length).toBeGreaterThan(0);
    expect(b.dust).toBe(true);
  });
  it('gives each crowned design its own colours', () => {
    const sets = ['spirit', 'shadow', 'frost', 'flame', 'stratus'].map(d => planCheckmateBow(d).crownFlutter!.colors.join());
    expect(new Set(sets).size).toBe(5);
  });
  it('slumps the crownless mud king slower, with no flutter', () => {
    const b = planCheckmateBow('Mud');
    expect(b.design).toBe('mud');
    expect(b.crownFlutter).toBeNull();
    expect(b.fallMs).toBeGreaterThan(KING_FALL_MS);
  });
  it('lays the king flat from whatever lean the card stands at', () => {
    for (const deg of [22, 28, 56]) {
      const lean = (deg * Math.PI) / 180, b = planCheckmateBow('spirit', lean);
      expect(b.fallAngle).toBeCloseTo(Math.PI / 2 - lean - 0.02, 12);
      expect(-lean - b.fallAngle).toBeGreaterThanOrEqual(-Math.PI / 2);   // flat on his back, not through the board
    }
  });
  it('bows an unknown design as a plain crowned king', () => {
    expect(planCheckmateBow('designed').crownFlutter).not.toBeNull();
  });
  it('maps each king design to a registered checkmate VFX timeline id', () => {
    const shipped = new Set(DEFAULT_PAPER_TIMELINES.map(t => t.id));
    for (const d of CHECKMATE_DESIGNS) expect(shipped.has(checkmateVfxId(d))).toBe(true);
    expect(shipped.has(checkmateVfxId('designed'))).toBe(true);
  });
});
