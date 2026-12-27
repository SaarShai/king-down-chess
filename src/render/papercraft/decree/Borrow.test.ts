import { expect, it } from 'vitest';
import { Group, Vector3 } from 'three';
import { GameRules } from '../../../game-rules';
import { parseSq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { planMoveBeatSheet } from '../PaperCombat';
import { TILE_SIZE } from '../types';
import { Strike } from '../vfx/Strike';
import { borrow, frameEcho, gallery, orbit } from './Borrow';

const context=new GameRules({ ...POWERS_BALANCED,kings:[null,null],hands:[['Mimic','Control'],['Mimic','Control']] });

it('shows an allied Rook over a Beast and the adjacent Queen for the Ogre capture', () => {
  const before=context.fromFen('r1bqk2r/pp1o1ppp/2n1p3/3p4/3P4/2S1P3/PPO2PPP/R2QK2R w - - 0 9');
  const board=before.board.slice();
  const moves=context.legalMoves(before);
  const mimic=moves.find(m=>m.power==='mimic' && m.from===parseSq('c3') && m.to===parseSq('c5'))!;
  const control=moves.find(m=>m.power==='control' && m.from===parseSq('c2') && m.to===parseSq('h7'))!;
  expect(borrow(context,before,mimic)).toEqual({square:parseSq('a1'),portrait:'/ui/pieces/rook-w.webp',control:false});
  expect(borrow(context,before,control)).toEqual({square:parseSq('d1'),portrait:'/ui/pieces/queen-w.webp',control:true});
  expect(borrow(context,before,{...mimic,power:'control'})).toBeUndefined();
  expect(before.board).toEqual(board);
});

it('reads the actual ally on the other side and skips an ordinary move', () => {
  const pos=context.fromFen('4k3/6b1/5r2/8/8/8/8/4K3 b - - 0 9');
  const move=context.legalMoves(pos).find(m=>m.power==='control' && m.from===parseSq('f6') && m.to===parseSq('d4'))!;
  expect(borrow(context,pos,move)?.portrait).toBe('/ui/pieces/bishop-b.webp');
  expect(borrow(context,pos,{...move,power:undefined})).toBeUndefined();
});

it('keeps the d8 Queen in view when a Rook borrows her diagonal to capture on f5',()=>{
  const pos=context.fromFen('2rq3k/6pp/8/5Q2/8/7P/5PP1/6K1 b - - 0 22');
  const move=context.legalMoves(pos).find(m=>m.power==='control' && m.from===parseSq('c8') && m.to===parseSq('f5'))!;
  expect(borrow(context,pos,move)).toEqual({square:parseSq('d8'),portrait:'/ui/pieces/queen-b.webp',control:true});
  const lens={x:1.5,y:1,w:2.3,h:2.3,zoom:2};
  const {centre,width}=frameEcho({x:1.1,y:3.12},1.67,lens,[{x:1.5,y:.8}]);
  expect(width).toBeCloseTo(.835);
  expect(centre.y+width*.6).toBeLessThan(lens.y+lens.h);
});

it('keeps a Knight that borrows an Archer shot on its stone throughout the capture', () => {
  const pos=context.fromFen('4k3/8/8/8/8/2pp4/2p5/AN2K3 w - - 0 1');
  const shot=context.legalMoves(pos).find(m=>m.power==='control' && m.from===m.to && m.from===parseSq('b1'))!;
  expect(borrow(context,pos,shot)?.square).toBe(parseSq('a1'));
  const sheet=planMoveBeatSheet(pos,shot,false,['spirit','shadow']);
  expect(sheet.piece).toBe('knight');
  expect(sheet.steps).toMatchObject([{kind:'ranged-capture',victim:parseSq('d3'),vfx:'paper-shot'}]);
  expect(sheet.steps[0].beats.some(b=>b.name==='travel' || b.name==='leap')).toBe(false);
});

it('keeps the copy away from the real donor and both ends of the move',()=>{
  const points=[{x:-3.5,y:-3.1},{x:-1.5,y:-1.2},{x:-1.5,y:.9}];
  const {x,y,w}=gallery(points);
  for (const at of points) expect(Math.abs(at.x-x)>w/2+.4 || Math.abs(at.y-y)>w*.255+.53).toBe(true);
  const copy=orbit(points[0],points[1],points[2],false);
  for (const c of [copy.start,copy.end]) {
    for (const p of points) expect(Math.hypot(c.x-p.x,c.y-p.y)).toBeGreaterThan(1.41);
  }
  const link=orbit(points[0],points[1],points[2],true);
  expect(link.end).toEqual(link.start);
});

it('keeps the painted spear on b1 while the borrowed arrow flies to d3',()=>{
  const env={host:{renderer:{},flipped:false,allPieces:()=>[{square:0}]},ink:{}};
  const anchors={foot:new Vector3(),impact:new Vector3(5,1,-5),victimFoot:new Vector3(5,0,-5)};
  const shot={timeline:{id:'paper-shot'},anchors};
  const knight={root:new Group(),currentBank:{id:'white-still',army:'white',character:'knight',kind:'still'}};
  const pose=new Group();
  const strike=new Strike(env as never,shot as never,knight as never,460,parseSq('b1'),parseSq('d3'),undefined,pose);
  for (let t=-460;t<=160;t+=10) {
    strike.update(t);
    expect(Math.hypot(pose.position.x,pose.position.z)).toBeLessThan(TILE_SIZE/2);
  }
});
