import { expect, it } from 'vitest';
import { GameRules } from '../../../game-rules';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { blessing } from './Spirit';

const setup=(power:'HolyLight'|'Mercy')=>new GameRules({...POWERS_BALANCED,kings:[{king:'Spirit',power},null]});

it('shows the Ogre and Queen on a capture, leaving the diagonal Beast and pawn alone',()=>{
  const rules=setup('HolyLight');
  const pos=rules.fromFen('r1bqk2r/pp1o1ppp/2n1p3/3p4/3P4/2S1P3/PPOp1PPP/R2QK2R w - - 0 9');
  const move=rules.legalMoves(pos).find(m=>m.from===sq('e1') && m.to===sq('d2'))!;
  const before=pos.board.slice();
  const light=blessing(rules,pos,move)!;
  expect(light.saved.map(s=>s.sq)).toEqual([sq('d1'),sq('c2')]);
  expect(light.hop).toBe(false);
  expect(light.saved.every(s=>s.source===sq('d2') && !s.exception)).toBe(true);
  expect(pos.board).toEqual(before);
});

it('shows all four protected neighbours at a quiet landing',()=>{
  const rules=setup('HolyLight');
  const pos=rules.fromFen('6k1/ppp3pp/7r/3P4/2S1N3/3PK3/PP3PPP/R6R w - - 0 8');
  const move=rules.legalMoves(pos).find(m=>m.from===sq('e3') && m.to===sq('d4'))!;
  expect(blessing(rules,pos,move)?.saved.map(s=>s.sq)).toEqual(['d3','c4','e4','d5'].map(sq));
  expect(blessing(rules,pos,{...move,power:'flight'})).toBeUndefined();
  expect(blessing(rules,pos,{...move,from:sq('d3')})).toBeUndefined();
});

it('shows the Mercy jump, all eight allies and exactly the pawn exceptions',()=>{
  const rules=setup('Mercy');
  const pos=rules.fromFen('4k3/pp4pp/2n2b2/8/2GQP3/2S1B3/2PNP3/3KR3 w - - 0 9');
  const move=rules.legalMoves(pos).find(m=>m.from===sq('d1') && m.to===sq('d3'))!;
  const light=blessing(rules,pos,move)!;
  expect(light.hop).toBe(true);
  expect(light.saved).toHaveLength(8);
  expect(light.saved.filter(s=>!s.exception).map(s=>s.sq)).toEqual([sq('c4')]);
  expect(blessing(rules,pos,{...move,pass:true})).toBeUndefined();
});

it('leaves an empty one-square step alone',()=>{
  const rules=setup('Mercy');
  const pos=rules.fromFen('4k3/8/6b1/8/8/8/8/R3K3 w - - 0 9');
  const move=rules.legalMoves(pos).find(m=>m.from===sq('e1') && m.to===sq('d1'))!;
  expect(blessing(rules,pos,move)).toBeUndefined();
});
