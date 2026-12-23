import { expect, it } from 'vitest';
import { GameRules } from '../../../game-rules';
import { decreeOf } from '../../../interface/play/cast';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { earthMove, March } from './March';

it('marches outside the starting rank for either army and keeps an ordinary double step plain',()=>{
  const rules=new GameRules({...POWERS_BALANCED,marchUses:0,kings:[{king:'Mud',power:'March'},{king:'Mud',power:'March'}]});
  for (const [side,start,finish,home,dest] of [['w','d4','d6','a2','a4'],['b','e5','e3','h7','h5']]) {
    const before=rules.fromFen('4k3/7p/8/4p3/3P4/8/P7/4K3 '+side+' - - 0 9');
    const moves=rules.legalMoves(before);
    const move=(a:string,b:string)=>moves.find(m=>m.from===sq(a) && m.to===sq(b))!;
    const active=move(start,finish);
    expect(earthMove(rules,before,active)).toBe('March');
    expect(earthMove(rules,before,move(home,dest))).toBeUndefined();
    expect(earthMove(rules,before,{...active,pass:true})).toBeUndefined();
    expect(earthMove(rules,before,{...active,power:'march'})).toBeUndefined();
    expect(decreeOf({...active,power:'march'})).toBe('March');
  }
});

it('holds the second mallet until the pawn reaches the middle and strikes only once on overshoot',()=>{
  for (const length of [410,917]) {
    const march=new March();
    expect(march.beats(100,.54).first).toBeLessThan(0);
    march.stride(175,length);
    expect(march.beats(175,0)).toMatchObject({u:0,first:0,second:-1});
    const next=175+length*.33;
    expect(march.beats(next,.51).second).toBe(0);
    expect(march.beats(next+.3*length,1.04).second).toBeCloseTo(.3);
    expect(march.beats(175+length,1).u).toBe(1);
  }
});

it('reads the glide in either orientation without counting the selection lift or the turning frames',()=>{
  for (const sign of [1,-1]) {
    const march=new March();
    let z=sign*2;
    march.stride(200,900,()=>z);
    const beat=(ms:number)=>march.beats(ms,march.progress(sign*2,-sign*2)).second;
    expect(beat(670)).toBe(-1);
    z=0;
    expect(beat(700)).toBe(0);
    z=-sign*2;
    expect(beat(790)).toBeCloseTo(.1);
  }
});
