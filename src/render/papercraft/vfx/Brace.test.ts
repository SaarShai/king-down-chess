import { describe, expect, it } from 'vitest';
import { Mesh, PlaneGeometry, Vector3 } from 'three';
import { recoilFrame, type Blow } from '../PaperDefeat';
import { drawStep } from './Arrow';
import { Brace, onSurface } from './Brace';

describe('the stagger before release', () => {
  it('drives the shoulders first and leaves the trailing edge behind on either flank', () => {
    for (const flank of [-1,1]) {
      const shot: Blow = { mode:'impale', arrow:true, flank, x:0, z:-1, force:1 };
      const first = recoilFrame(shot,.09);
      const ankle = recoilFrame(shot,.21);
      expect(first.bend!*flank).toBeGreaterThan(.45);
      expect(Math.abs(first.rock)).toBeLessThan(.1);
      expect(Math.abs(ankle.rock)).toBeGreaterThan(.39);
      expect([ankle.x,ankle.y,ankle.z].every(n=>n===0)).toBe(true);
      expect(recoilFrame(shot,.35).y).toBeGreaterThan(0);
      expect(recoilFrame(shot,.44).bend).toBeCloseTo(0);
      const brace = new Brace(), face = new Mesh();
      brace.angle = first.bend!;
      const boot = new Vector3(.14,.06,0);
      const chest = new Vector3(0,.67,0);
      const lance = new Vector3(-flank*.32,.67,0);
      brace.fold(boot); brace.fold(chest); brace.fold(lance);
      expect(boot.toArray()).toEqual([.14,.06,0]);
      expect(chest.x*flank).toBeGreaterThan((lance.x*flank+.32)*1.6);
      brace.dispose(face);
    }
  });

  it('keeps the point in the contact surface and restores both untouched faces', () => {
    const full = new PlaneGeometry(5,8).translate(.2,2.4,0);
    full.computeBoundingBox(); full.computeBoundingSphere();
    const planes = { full, fullBack:full.clone() };
    const face = new Mesh(full), front = new Mesh(full), back = new Mesh(planes.fullBack);
    front.userData = {half:'lo'}; back.userData = {half:'lo',back:true};
    const brace = new Brace();
    const point = new Vector3(0,2,0);
    brace.prepare(full,4);
    expect(onSurface(face,point.clone())).toEqual(point);
    brace.angle = -.53;
    brace.pose(face,planes,[front,back],4,true);
    const socket = onSurface(face,point.clone());
    const positions = front.geometry.attributes.position;
    expect(back.geometry.attributes.position).toBe(positions);
    expect(socket.x).toBeLessThan(-.34);
    expect(Array.from({length:positions.count},(_,i) =>
      new Vector3().fromBufferAttribute(positions,i).distanceTo(socket)
    ).some(d=>d<1e-5)).toBe(true);
    expect(face.geometry).toBe(full);
    brace.angle = 0;
    brace.pose(face,planes,[front,back],4,true);
    expect(front.geometry).toBe(full);
    expect(back.geometry).toBe(planes.fullBack);
    expect(onSurface(face,point.clone())).toEqual(point);
    brace.dispose(face);
  });

  it('steps farther outside a soldier on the firing line and respects both occupied shoulders', () => {
    for (const flipped of [true,false]) for (const dy of [-1,1]) {
      const sq = (n: number) => flipped ? 63-n : n;
      const soldier = {square:sq(27+8*dy)};
      const from = sq(27);
      expect(Math.abs(drawStep(from,dy,flipped,[soldier]))).toBeGreaterThan(Math.abs(drawStep(from,dy,flipped,[])));
      expect(Math.abs(drawStep(from,dy,flipped,[soldier,{square:sq(26)},{square:sq(28)}]))).toBeLessThan(.3);
    }
  });
});
