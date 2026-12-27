import { expect, it } from 'vitest';
import { GameRules } from '../../../game-rules';
import { reserveChoices } from '../../../interface/play/cast';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { arrival, offering, returning, threshold } from './Return';

const rules=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['Salvation','Sacrifice'],['Salvation','Sacrifice']]});

it('recalls the same Rook after a real capture, through a Pawn or onto a free back square',()=>{
  const start=rules.fromFen('r1bqk2r/pp1o1ppp/2n1p3/3pR3/3P4/2S1P3/PPO2PPP/R2QK3 b - - 0 9');
  const move=rules.legalMoves(start).find(m=>m.from===sq('c6') && m.to===sq('e5'))!;
  const before=rules.makeMove(start,move);
  const moves=rules.legalMoves(before), snapshot=Array.from(before.lost!);
  const saved=moves.find(m=>m.power==='salvation' && m.to===sq('f1'))!;
  const folded=moves.find(m=>m.power==='sacrifice' && m.from===sq('d4'))!;
  expect(returning(before,saved)).toMatchObject({fold:false,portrait:'/ui/pieces/rook-w.webp'});
  expect(returning(before,folded)).toEqual({fold:true,portrait:'/ui/pieces/rook-w.webp',pawn:'/ui/pieces/pawn-w.webp'});
  expect(returning(before,{...folded,power:undefined})).toBeUndefined();
  expect(returning(before,{...saved,pass:true})).toBeUndefined();
  expect(before.lost).toEqual(snapshot);
});

it('shows the actual Black Knight, even when the painting shows a white rook',()=>{
  const pos=rules.fromFen('r1bqk3/pp1o1ppp/4p3/3pn3/3P4/2S1P3/PPO2PPP/R2QK2R b - - 0 10 ln');
  const drop=rules.legalMoves(pos).find(m=>m.power==='salvation' && m.to===sq('h8'))!;
  expect(returning(pos,drop)?.portrait).toBe('/ui/pieces/knight-b.webp');
});

it('names the real reserve before placing it, without implying a choice of target',()=>{
  const daily=rules.fromFen('K7/2k5/8/3R4/8/8/8/1a6 b - - 0 1 lm');
  const choices=rules.legalMoves(daily).filter(m=>m.power==='salvation');
  expect(choices).toHaveLength(7);
  expect(reserveChoices(choices)).toEqual(['Maester']);
  const mixed=rules.fromFen('4k3/8/8/8/8/8/4P3/4K3 w - - 0 11 lRN');
  for (const tag of ['salvation','sacrifice']) {
    expect(reserveChoices(rules.legalMoves(mixed).filter(m=>m.power===tag))).toEqual(['Knight','Rook']);
  }
  expect(reserveChoices([])).toEqual([]);
});

it('folds an edge pawn into the same opening that the returned piece uses',()=>{
  for (const x of [-3.72,0,3.72]) for (const y of [-3.4,.5,2.67]) {
    const at={x,y};
    expect(offering(at,272)).toMatchObject({x,y,grow:0,crease:0});
    const exit=offering(at,646);
    expect(exit).toMatchObject({...threshold(at,3.28),grow:1,crease:1});
    for (let ms=272;ms<=646;ms+=10) {
      const frame=offering(at,ms);
      expect(frame.foot+frame.height).toBeLessThan(4.21);
    }
  }
});

it('hands over the portrait to one standing piece even on a late animation frame',()=>{
  expect(arrival(false,1100)).toBeLessThan(1);
  expect(arrival(false,1100,1100)).toBe(1);
  expect(arrival(true,1200)).toBe(0);
  expect(arrival(true,1200,800)).toBeLessThan(1);
  expect(arrival(true,1260,800)).toBe(1);
});

it('keeps the whole arch in view on both back ranks',()=>{
  for(const x of [-3.8,-1.6,1.6,3.8]) for(const y of [-3.42,3.19]) {
    const at=threshold({x,y},4.28);
    expect(Math.abs(at.x)+2.11).toBeLessThan(4.2);
    expect(at.y+4.28).toBeLessThan(4.12);
    if (Math.abs(x)<2 && y<0) expect(at).toEqual({x,y});
  }
});
