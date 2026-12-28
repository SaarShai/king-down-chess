import { expect, it } from 'vitest';
import { GameRules } from '../../../game-rules';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { shadowOf } from './Shadow';
import { flightPath } from './path';

it('aims Death Touch at the captive without moving the king in either army',()=>{
  const rules=new GameRules({...POWERS_BALANCED,deathTouchReach:true,kings:[{king:'Shadow',power:'DeathTouch'},{king:'Shadow',power:'DeathTouch'}]}); // both reaches: a match from before the first update
  for (const [side,from,to] of [['w','e1','e3'],['b','e8','d7']]) {
    const pos=rules.fromFen('4k3/3N4/8/8/8/4n3/8/4K3 '+side+' - - 0 9');
    const shot=rules.legalMoves(pos).find(m=>m.from===sq(from) && m.captures.includes(sq(to)))!;
    expect(shot.from).toBe(shot.to);
    expect(shadowOf(rules,pos,shot)).toEqual({name:'DeathTouch',target:sq(to)});
    expect(shadowOf(rules,pos,{...shot,pass:true})).toBeUndefined();
    expect(shadowOf(rules,pos,{...shot,power:'control'})).toBeUndefined();
  }
});

it('reserves the crescent for a move that needs Darkness',()=>{
  const rules=new GameRules({...POWERS_BALANCED,kings:[{king:'Shadow',power:'Darkness'},null]});
  const pos=rules.fromFen('r3k2r/pp3ppp/4p3/3n4/3PP3/1S6/PP3PPP/R3K2R w - - 0 9');
  const moves=rules.legalMoves(pos);
  const find=(from:string,to:string)=>moves.find(m=>m.from===sq(from) && m.to===sq(to))!;
  for (const [from,to] of [['e1','g1'],['d4','c5'],['d4','d5']])
    expect(shadowOf(rules,pos,find(from,to))).toEqual({name:'Darkness',target:sq(to)});
  for (const [from,to] of [['e1','d1'],['e4','e5']])
    expect(shadowOf(rules,pos,find(from,to))).toBeUndefined();
  expect(shadowOf(rules,pos,{...find('d4','c5'),power:'flight'})).toBeUndefined();
  expect(flightPath('Darkness',sq('e1'),sq('g1'),false).height).toBeLessThan(-1);
});
