import { afterEach, expect, it } from 'vitest';
import {
  G, K, P, colorOf, genPiece, inCheck, isAttacked, legalMoves, makeMove, materialDraw,
  moveNumber, parseSq, rank, typeOf, type Color, type Move, type Position,
} from '../rules/engine';
import { fromFen, toLan } from '../rules/setup';
import { RULES, setRules, type CardName } from '../rules/rules';
import { tagHolds } from '../../tools/rules-matrix/oracles';
import { counterexample, shrinkMoveSequence } from '../../tools/lib/property-witness';

afterEach(() => { setRules(); });
const sides = [0,1] as const;
const insufficient = (p: Position) => materialDraw(p.board,p.used,p.lost,p.waiting,p.drawn,p.last);
const mate = (p: Position) => inCheck(p) && !legalMoves(p).length;
const last = <T>(a: readonly T[]) => a[a.length-1];

function misplaced(p: Position): boolean {
  return p.board.some((v,s) => {
    if (typeOf(v) === P) return rank(s) === 0 || rank(s) === 7;
    if (typeOf(v) !== G) return false;
    return (RULES.guardNoSecondRank && rank(s) === (colorOf(v) ? 6 : 1)) ||
      (RULES.guardNoCapital && [27,28,35,36].includes(s));
  });
}

function attackMismatch(p: Position): boolean {
  for (const side of sides) {
    const attacks: Move[] = [];
    p.board.forEach((v,s) => { if (v && colorOf(v) === side) genPiece(p.board,s,'attacks',attacks); });
    const targets = new Set(attacks.map(m => m.captures[0]));
    for (let s=0; s<64; s++) if (p.board[s] && colorOf(p.board[s]) !== side &&
      targets.has(s) !== isAttacked(p.board,s,side)) return true;
  }
  return false;
}

it('proves placement and the attack mirror for every ordered pair of support pieces', () => {
  const types = Array.from({length:16},(_,i)=>i).filter(t=>t!==K);
  const pairs = new Set<string>();
  let boards = 0, transitions = 0, deadEdges = 0;
  // Each domain includes two kings, an optional supporter per army, and both turns.
  const swap = {squares:[],lines:['n'],rules:[{when:{on:'always'},does:{a:'swap',with:'enemy'}}],like:null} satisfies NonNullable<typeof RULES.design>;
  for (const design of [null,swap]) {
    setRules({guardNoCapital:true,guardNoSecondRank:true,design});
    for (const [a,b] of [['b2','c3'],['d3','e4'],['c7','d8'],['f5','e6'],['b1','b2']]) {
      for (const white of types) for (const black of types) for (const turn of sides) {
        const p = {...fromFen('7k/8/8/8/8/8/8/K7 w - - 0 5'),turn};
        p.board[parseSq(a)] = white;
        p.board[parseSq(b)] = black && (black | 16);
        if (misplaced(p) || inCheck(p,(turn ^ 1) as Color)) continue;
        boards++; pairs.add(white + '/' + black);
        if (attackMismatch(p)) counterexample('attack mirror',[p],[],s => attackMismatch(last(s)));
        const dead = insufficient(p);
        for (const m of legalMoves(p)) {
          const q = makeMove(p,m);
          transitions++;
          if (misplaced(q)) counterexample('pawn or Guard landing',[p,q],[m],s => misplaced(last(s)));
          if (dead) {
            deadEdges++;
            if (mate(q)) counterexample('mate from a dead position',[p,q],[m],s => insufficient(s[0]) && mate(last(s)));
          }
        }
      }
    }
  }
  expect(pairs.size).toBe(225);
  expect(transitions).toBeGreaterThan(10000);
  console.info('sparse proof', {pairs:pairs.size, boards, transitions, deadEdges});
});

it('proves the turn machine for every allowed phase and every outgoing legal action', () => {
  let states = 0, edges = 0;
  const tags = new Set<string>();
  for (const secondPlayerDoubleFirstTurn of [false,true]) for (const markFree of [false,true]) {
    setRules({secondPlayerDoubleFirstTurn,markFree,classicChess:true,
      hands:[['Freeze','GrowthB','Haste','Rage','RageB','Rally'],['Freeze','GrowthB','Haste','Rage','RageB','Rally']],
      piles:[['Spawn'],['Spawn']]});
    for (const turn of sides) for (const move of [1,2]) for (const doubled of [false,true]) {
      if (doubled && !(turn === 1 && move === 1 && secondPlayerDoubleFirstTurn)) continue;
      for (const phase of ['normal','free','haste'] as const) {
        const p: Position = {...fromFen('4k2r/8/8/8/8/8/P7/K6R w - - 0 1'),turn,move,
          ...(doubled ? {doubled:true as const} : {}),
          ...(phase === 'free' ? {free:true} : phase === 'haste' ? {haste:parseSq(turn ? 'h8':'h1')} : {})};
        const pending = secondPlayerDoubleFirstTurn && turn === 1 && move === 1 && !doubled;
        states++;
        for (const m of legalMoves(p)) {
          tags.add(m.power ?? (m.pass ? 'pass':'ordinary')); edges++;
          const violates = (ss: readonly Position[], ms: readonly Move[]) => {
            if (!ms.length) return false;
            const q = last(ss), action = last(ms), held = tagHolds(RULES,action);
            const stays = held || pending;
            return q.turn !== (stays ? turn : turn ^ 1) || moveNumber(q) !== move + Number(turn === 1 && !stays) ||
              !!q.doubled !== (stays && (doubled || (pending && !held))) ||
              (pending && inCheck(q,0));
          };
          const q = makeMove(p,m);
          if (violates([p,q],[m])) counterexample('opening turn',[p,q],[m],violates);
        }
      }
    }
  }
  expect([...tags].sort()).toEqual(['freeze','growthb','haste','ordinary','pass','rage','rageb','rally']);
  console.info('turn proof',{states,edges});
});

it('hunts checkmates from every declared draw in the bounded card and reserve domain', () => {
  const hands: CardName[][] = [[],['Strike'],['Spawn'],['Salvation'],['Morph'],['MorphB'],['Mirror'],['MirrorB'],
    ['Growth'],['GrowthB'],['MirrorB','Growth'],['MirrorB','Morph']];
  const piles: CardName[][] = [[],['Spawn'],['MorphB'],['Mirror']];
  let roots = 0, draws = 0, edges = 0, mates = 0;
  function hunt(states: Position[], moves: Move[], remaining: number, declared: boolean) {
    const p = last(states);
    if (!remaining && !inCheck(p)) return;
    const legal = legalMoves(p);
    if (!legal.length && inCheck(p)) {
      mates++;
      if (declared) counterexample('reachable mate after material draw',states,moves,s => insufficient(s[0]) && mate(last(s)));
      return;
    }
    if (!remaining) return;
    for (const m of legal) {
      const q = makeMove(p,m); edges++;
      hunt([...states,q],[...moves,m],remaining-1,declared);
    }
  }
  for (const hand of hands) for (const pile of piles) for (const theirs of [undefined,'Spawn','Growth','GrowthB','Morph'] as const) {
    setRules({hands:[hand, theirs ? [theirs] : []],piles:[pile,[]], guardReserve:'any',guardCaptures:'none'});
    for (const reserve of [0,1]) for (const boardGuard of [false,true]) {
      const p: Position = {...fromFen('7k/5K2/8/8/8/8/8/8 w - - 0 5'),waiting:[reserve,0],
        ...(theirs ? {last:[undefined,theirs] as Position['last'],used:[0,1] as [number,number]} : {})};
      if (boardGuard) p.board[7] = G;
      roots++;
      const declared = insufficient(p);
      if (declared) { draws++; hunt([p],[],1,true); }
      else if (boardGuard && !reserve && !pile.length && !theirs && hand.includes('Morph')) hunt([p],[],1,false);
    }
  }
  // Full three-ply trees on a tiny board include both a genuine draw and an actual mating resource.
  for (const hand of [[],['MorphB']] as CardName[][]) {
    setRules({hands:[hand,[]],guardCaptures:'none'});
    const p = fromFen('7k/5K2/8/8/8/8/8/7G w - - 0 5');
    hunt([p],[],3,insufficient(p));
  }
  for (const card of ['Morph','MorphB','Mirror','MirrorB'] as const) {
    const mirror = card === 'Mirror', own = card === 'MirrorB';
    setRules({hands:[own ? ['Growth',card] : [card],mirror ? ['Growth'] : []],
      piles:[mirror || own ? ['MorphB'] : [],[]],guardReserve:'any',guardCaptures:'none'});
    const p = fromFen('7k/5K2/8/8/8/8/8/8 w - - 0 5');
    if (mirror || own) {
      p.board[7] = G;
      if (mirror) { p.used = [0,1]; p.last = [undefined,'Growth']; }
    } else p.waiting = [1,0];
    const before = mates;
    hunt([p],[],3,insufficient(p));
    expect(mates,card).toBeGreaterThan(before);
  }
  expect(roots).toBe(960);
  expect(draws).toBeGreaterThan(100);
  expect(mates).toBeGreaterThan(0);
  console.info('material proof',{roots,draws,edges,mates});
});

it('shrinks legal witnesses to their shortest replayable subsequence', () => {
  const p = fromFen('7k/8/8/8/8/8/P7/K5R1 w - - 0 5');
  const moves: string[] = [], positions = [p];
  for (const lan of ['Rg1-g2','Kh8-h7','Rg2-g3']) {
    const q = last(positions), m = legalMoves(q).find(m => toLan(q,m) === lan)!;
    positions.push(makeMove(q,m)); moves.push(lan);
  }
  for (let n=1; n<=3; n++) expect(shrinkMoveSequence(p,moves,s => last(s).board.every((b,i)=>b === positions[n].board[i]))).toEqual(moves.slice(0,n));
  const noisy = ['Rg1-g2','Kh8-h7','Rg2-g1','Kh7-h8','a2-a3'];
  expect(shrinkMoveSequence(p,noisy,s => last(s).board[parseSq('a3')] === P)).toEqual(['a2-a3']);
});
