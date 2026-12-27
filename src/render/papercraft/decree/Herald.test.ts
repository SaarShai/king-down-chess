import { expect, it } from 'vitest';
import { GameRules } from '../../../game-rules';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { decreeOf } from '../../../interface/play/cast';
import { drag } from './Lift';
import { choice, shellBase } from './Morph';
import { flightPath } from './path';
import { flagSize, relay, shoulder } from './Rally';

const rules=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['Curse','MorphP','Rally'],['Curse','MorphP','Rally']]});
const fen='r1bqk2r/pp1o1ppp/2n1p3/3p4/3P4/2S1P3/PPO2PPP/R2QK2R';
const white=rules.fromFen(fen+' w - - 0 9'), black=rules.fromFen(fen+' b - - 0 9');

it('pulls a cursed Knight across the stone in two tugs, without starting its usual leap',()=>{
  const move=rules.legalMoves(white).find(m=>m.from===sq('c6') && m.to===sq('b5'))!;
  expect(decreeOf(move)).toBe('Curse');
  for (const flip of [false,true]) {
    const path=flightPath('Curse',move.from,move.to,flip);
    expect(path.main).toEqual({x:0,z:0});
    expect(path.height).toBeLessThan(.1);
  }
  expect([0,.27,.4,1].map(drag)).toEqual([0,.24,.24,1]);
  for(let k=1;k<=60;k++) expect(drag(k/60)).toBeGreaterThanOrEqual(drag((k-1)/60));
});

it('opens the shell on the chosen piece in the moving army',()=>{
  for (const [pos,suffix] of [[white,'w'],[black,'b']] as const) {
    const moves=rules.legalMoves(pos).filter(m=>m.power==='morphp');
    expect(decreeOf(moves[0])).toBe('MorphP');
    expect(new Set(moves.map(m=>choice(pos,m)?.portrait))).toEqual(new Set(['knight','bishop'].map(name=>'/ui/pieces/'+name+'-'+suffix+'.webp')));
  }
});

it('keeps the marble pawn on its file and shrinks the shell at the far edge',()=>{
  for (const x of [-3.61,0,3.61]) for (const y of [-2.6,0,1.9,2.52]) {
    const base=shellBase({x,y});
    expect(Math.abs(x-base.x)).toBeLessThan(.2);
    expect(Math.abs(y-base.y)).toBeLessThan(.2);
    expect(base.y+2.82*base.scale).toBeLessThanOrEqual(4.25);
  }
});

it('passes the flag from the first landing on a real Rally and never on a pass or Haste',()=>{
  const first=rules.legalMoves(white).find(m=>m.power==='rally' && m.from===sq('c3') && m.to===sq('b4'))!;
  expect(decreeOf(first)).toBe('Rally');
  expect(relay(white,first)).toBeUndefined();
  const next=rules.makeMove(white,first);
  const second=rules.legalMoves(next).find(m=>m.from===sq('c2') && m.to===sq('d3'))!;
  expect(relay(next,second)).toBe(first.to);
  expect(relay(next,{...second,pass:true})).toBeUndefined();
  expect(relay({...next,rage:undefined},second)).toBeUndefined();
  expect(shoulder({x:-1.5,y:-2.5},{x:-.5,y:-1.5})).toBe(-1);
  expect(shoulder({x:1.5,y:2.5},{x:.5,y:1.5})).toBe(-1);
});

it('keeps the flying crown on the board near both rails',()=>{
  for (const side of [-1,1]) {
    const edge=flagSize({x:side*3.5,y:0},side,2.39);
    expect(edge).toBeLessThan(1);
    expect(edge).toBeGreaterThan(.6);
    expect(flagSize({x:side*3.5,y:0},-side,2.39)).toBe(2.39);
    expect(flagSize({x:0,y:3.5},side,2.39)).toBeLessThan(1);
  }
});
