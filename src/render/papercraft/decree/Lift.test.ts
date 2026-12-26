import { Group, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import type { PaperBoardScene } from '../PaperBoardScene';
import type { PaperPieceHandle } from '../types';
import { Lift } from './Lift';

function unit(square: number) {
  return {square,root:new Group(),hingeGroup:new Group()} as PaperPieceHandle;
}

it('puts both Sky Lift stones back and restores the scale of a rider when interrupted', async () => {
  const carryTile=vi.fn(), follow=vi.fn();
  const scene={flipped:false,carryTile} as unknown as PaperBoardScene;
  const lift=new Lift('SkyLift',0,18,scene,1,follow);
  const a=unit(0), b=unit(18);
  a.hingeGroup.scale.set(1.1,.91,1);
  const glide=vi.fn(async (_p: PaperPieceHandle, _a: number, _b: number, _ms: number, _hop: number, _stop: number,
    _bow: {x:number;z:number}, curve: (t: number)=>number) => { curve(.5); });
  await lift.carry(glide,a,b);
  expect(glide.mock.calls.map(args=>args.slice(1,4))).toEqual([[0,18,658],[18,0,658]]);
  expect(follow).toHaveBeenCalledOnce();
  lift.accent(a);
  a.root.position.set(2,5,6);
  const slab=lift.stoneUnder(a,0);
  expect(slab).toMatchObject({x:2,y:5});
  expect(slab!.z).toBeLessThan(6);
  lift.stoneUnder(b,18);
  expect(a.hingeGroup.scale.y).toBeGreaterThan(1);
  expect(carryTile).toHaveBeenCalledWith(18,expect.any(Vector3));
  lift.settle(); lift.settle();
  expect(carryTile.mock.calls.slice(2)).toEqual([[0],[18]]);
  expect(lift.stoneUnder(a,0)).toBeUndefined();
  expect(a.hingeGroup.scale.toArray()).toEqual([1.1,.91,1]);
});

it('hands a lifted attacker back to the strike at touchdown, before contact', () => {
  const lift=new Lift('Leap',0,24,{} as PaperBoardScene,1,()=>{});
  const rook=unit(0), scale=rook.hingeGroup.scale;
  scale.setScalar(.6);
  lift.u=.5; lift.accent(rook);
  expect(scale.x).toBeGreaterThan(.6);
  lift.u=1; lift.accent(rook);
  expect(scale.x).toBe(.6);
  scale.set(.81,.69,1);
  lift.accent(rook); lift.settle();
  expect(scale.toArray()).toEqual([.81,.69,1]);
});

it('returns a blocker to its exact footing and preserves the approach clock on a Hop capture', async () => {
  const pawn=unit(8), rook=unit(0);
  pawn.hingeGroup.position.y=.05;
  const carryTile=vi.fn();
  const scene={flipped:false,carryTile,getPiece:(s:number)=>s===8 ? pawn : undefined,getTileLift:()=>0} as unknown as PaperBoardScene;
  const lift=new Lift('Vault',0,16,scene,.6,()=>{});
  lift.wave(0,16,.73);
  expect(pawn.hingeGroup.position.y).toBeGreaterThan(.25);
  const [square,top,depth]=carryTile.mock.calls[0];
  expect(square).toBe(8);
  expect(depth).toBeGreaterThan(.88*top.y);
  expect(depth).toBeLessThanOrEqual(top.y);
  expect(pawn.square).toBe(8);
  const glide=vi.fn(async()=>{});
  await lift.approach(glide,rook,215,.95);
  expect(glide).toHaveBeenCalledWith(rook,0,16,215,expect.any(Number),expect.any(Number),expect.any(Object),expect.any(Function),expect.any(Number));
  expect(glide.mock.calls[0].at(-1)).toBeGreaterThan(1);
  lift.settle();
  expect(pawn.hingeGroup.position.y).toBe(.05);
  expect(carryTile).toHaveBeenLastCalledWith(8);
});
