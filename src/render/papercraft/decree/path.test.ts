import { expect, it } from 'vitest';
import { decreeOf } from '../../../interface/play/cast';
import { arc, seams, visibleScars } from './path';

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
