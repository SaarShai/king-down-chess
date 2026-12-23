import { expect, it } from 'vitest';
import { decreeOf } from '../../../interface/play/cast';
import { arc, flightPath, mantleCentre, seams, visibleScars } from './path';

it('opens the Burn painting on a capture and leaves a plain capture alone', () => {
  const move = { from: 18, to: 36, captures: [36] };
  expect(decreeOf({ ...move, power: 'burn' })).toBe('Burn');
  expect(decreeOf(move)).toBeUndefined();
  expect(decreeOf({ ...move, power: 'burn', pass: true })).toBeUndefined();
});

it('the fire starts at the painting and reaches the piece in either orientation', () => {
  for (const x of [-2, 2, 0]) {
    const a = { x, y: 3 }, b = { x: -x, y: -2 };
    expect(arc(a,b,.8,0)).toMatchObject(a);
    expect(arc(a,b,.8,1)).toMatchObject(b);
    expect(arc(a,b,.8,.5).x).toBeGreaterThan(0);
  }
});

it('ends Frost at the marked piece and reverses the ice path for the far army', () => {
  const move={from:35,to:35,captures:[]};
  expect(decreeOf({...move,power:'freeze'})).toBe('Freeze');
  expect(decreeOf({...move,power:'ward'})).toBe('IceWall');
  expect(decreeOf({...move,power:'freeze',pass:true})).toBeUndefined();
  const white=seams(4,35,false,true), black=seams(4,35,true,true);
  expect(white.at(-1)).toEqual({x:-.5,y:.5});
  expect(black.map(p => [p.x+0,p.y+0])).toEqual(white.map(p => [0-p.x,0-p.y]));
  expect(seams(4,4,false,true)).toEqual([{x:.5,y:-3.5}]);
});

it('traces both edges of the joint from the king on e1 to the Beast on c3', () => {
  expect(seams(4,18,false,true)).toEqual([
    {x:.5,y:-3.5}, {x:0,y:-3}, {x:-1,y:-3}, {x:-1,y:-2}, {x:-1.5,y:-1.5},
  ]);
  expect(seams(4,18,false,false)[2]).toEqual({x:0,y:-2});
  expect(seams(4,18,true,false)[2].x).toBeCloseTo(0);
  expect(seams(4,18,true,false)[2].y).toBe(2);
  for (const from of [0,4,7,18,47,63]) for (let to=0;to<64;to++) {
    const points=seams(from,to,true,false);
    const joint=points.slice(1,-1);
    expect(joint.every(p=>Number.isInteger(p.x) && Number.isInteger(p.y) && Math.max(Math.abs(p.x),Math.abs(p.y))<=3)).toBe(true);
    expect(joint.every((p,i)=>!i || Math.abs(p.x-joint[i-1].x)+Math.abs(p.y-joint[i-1].y)===1)).toBe(true);
  }
});

it('opens the Flame King on his spent power and leaves the second Haste action alone', () => {
  const move={from:18,to:34,captures:[]};
  expect(decreeOf({...move,power:'strike'})).toBe('Strike');
  expect(decreeOf({...move,power:'haste'})).toBe('Haste');
  expect(decreeOf({...move,power:'haste',pass:true})).toBeUndefined();
  expect(decreeOf(move)).toBeUndefined();
});

it('uncovers the previous mark if the reply on that same square is undone', () => {
  const marks = [{square:18,ply:36,art:'stone'},{square:18,ply:37,art:'ash'}];
  expect(visibleScars(marks,36)).toEqual([marks[0]]);
  expect(visibleScars(marks,38)).toEqual([marks[1]]);
});

it('keeps the burned stone for one reply and erases only the undone cast', () => {
  const first = { square: 36, ply: 17 }, reply = { square: 27, ply: 18 };
  const marks = [first, reply];
  expect(visibleScars(marks, 16)).toEqual([]);
  expect(visibleScars(marks, 17)).toEqual([first]);
  expect(visibleScars(marks, 18)).toEqual(marks);
  expect(visibleScars(marks, 19)).toEqual([reply]);
  expect(visibleScars(marks, 20)).toEqual([]);
});

it('gives Flight, Sky Lift and both jumps a trajectory, including a Hop capture', () => {
  const move={from:0,to:24,captures:[]};
  expect(decreeOf({...move,power:'flight'})).toBe('Flight');
  expect(decreeOf({...move,power:'skylift',to:18})).toBe('SkyLift');
  expect(decreeOf({...move,power:'leap'})).toBe('Leap');
  expect(decreeOf({...move,power:'vault',to:48,captures:[48]})).toBe('Vault');
  expect(decreeOf({...move,power:'mimic'})).toBe('Mimic');
  expect(decreeOf({...move,power:'control',captures:[24]})).toBe('Control');
  expect(decreeOf({...move,power:'mimic',pass:true})).toBeUndefined();
});

it('separates both Sky Lift stones at the crossing and keeps their centres on the board', () => {
  for (const from of [0, 1, 7, 18, 28, 47, 63]) for (let to=0;to<64;to++) {
    if (to===from) continue;
    const {main,second,height}=flightPath('SkyLift',from,to,false);
    const x=((from&7)+(to&7)-7)/2, z=(7-(from>>3)-(to>>3))/2;
    expect(Math.hypot(main.x-second.x,main.z-second.z)).toBeCloseTo(1.98);
    expect(height).toBeGreaterThan(1.28);
    for (const off of [main,second]) expect(Math.max(Math.abs(x+off.x),Math.abs(z+off.z))).toBeLessThan(3.52);
  }
});

it('brings flights under the far phone header on either side and avoids a landing beside the caster', () => {
  const far=flightPath('Flight',56,60,false);
  expect(far.main.z).toBeGreaterThan(2);
  expect(flightPath('Flight',7,3,true)).toEqual(far);
  expect(flightPath('Leap',0,24,false).main.x).toBeGreaterThan(.65);
  const actor={x:-3.5,y:3}, end={x:.5,y:2};
  const x=mantleCentre({x:.5,y:3},actor,end);
  for (const p of [actor,end]) expect(Math.abs(p.x-x)).toBeGreaterThan(1.54);
});
