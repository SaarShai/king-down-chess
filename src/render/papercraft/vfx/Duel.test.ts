import { describe, expect, it } from 'vitest';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { squareToWorld, type PaperSceneHost } from '../types';
import { atRest, AttackHistory, attackZoom, DuelLens, shotWeight } from './Duel';
import { figurePoint, type StrikeFigure } from './FigurePoints';

describe('following an attack', () => {
  it('holds on the reaction until the armour separates, even with a short wind-up', () => {
    for (const lead of [95,245,460]) for (const depth of [.32,1.3]) {
      const at = (t: number) => shotWeight(t,lead,depth);
      expect(at(-lead)).toBe(0);
      expect(at(-lead*.7)).toBeLessThan(at(-lead*.2));
      expect(at(0)).toBe(1);
      expect(at(210)).toBe(1);
      expect(at(310)).toBeGreaterThan(at(375));
      expect(at(490)).toBe(0);
    }
  });

  it('eases the third attack of each kind until the next game', () => {
    const history = new AttackHistory();
    expect(history.take('beast-maul')).toBe(1);
    expect(history.take('beast-maul-2')).toBe(1);
    expect(history.take('beast-maul-3')).toBeLessThan(.5);
    expect(history.take('paper-shot')).toBe(1);
    expect(history.take('beast-maul')).toBeLessThan(.5);
    history.clear();
    expect(history.take('beast-maul')).toBe(1);
  });

  it('keeps picking aligned at the edges and restores the current fit after a skip or resize', () => {
    const camera = new PerspectiveCamera(16,.95,1,200);
    camera.position.set(0,80,38);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    const host = { camera, reducedMotion: false };
    const lens = new DuelLens(host as PaperSceneHost);
    for (const aspect of [.95,1.27]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      const fit = camera.projectionMatrix.clone(), inverse = camera.projectionMatrixInverse.clone();
      for (const flipped of [true,false]) for (const sq of [0,7,27,56,63]) {
        const {x,z} = squareToWorld(sq,flipped);
        const b = new Vector3(x,0,z), rest = b.clone().project(camera);
        const a = b.clone().multiplyScalar(.71);
        lens.start();
        lens.track(1,a,b,.63,.12,.86,1.1);
        lens.finish();
        expect(camera.projectionMatrix.elements[0]).toBeGreaterThan(fit.elements[0]*1.9);
        expect(attackZoom(camera)).toBeCloseTo(camera.projectionMatrix.elements[0]/fit.elements[0],10);
        const tap = b.clone().project(camera);
        expect(Math.max(Math.abs(tap.x), Math.abs(tap.y))).toBeLessThan(1);
        // The marks of the page keep the place of the square at rest while the camera is close.
        const mark = tap.clone(); atRest(camera, mark);
        expect(Math.hypot(mark.x - rest.x, mark.y - rest.y)).toBeLessThan(1e-10);
        expect(Math.hypot(tap.x - rest.x, tap.y - rest.y)).toBeGreaterThan(.1);
        expect(tap.unproject(camera).distanceTo(b)).toBeLessThan(1e-10);
        lens.reset();
        expect(attackZoom(camera)).toBe(1);
        expect(camera.projectionMatrix.equals(fit)).toBe(true);
        expect(camera.projectionMatrixInverse.equals(inverse)).toBe(true);
      }
      host.reducedMotion = true;
      lens.track(1,new Vector3(),new Vector3(),.5,0,0,1);
      lens.finish();
      expect(camera.projectionMatrix.equals(fit)).toBe(true);
      expect(attackZoom(camera)).toBe(1);
      host.reducedMotion = false;
    }
  });

  it('uses figure sockets before bank data and mirrors them around the feet', () => {
    const hingeGroup = new Group(), out = new Vector3();
    hingeGroup.position.set(10,3,-1);
    hingeGroup.scale.set(-.5,1.25,1);
    const figure = { hingeGroup, height:4,
      strikePoint(part,phase,side,v) {
        if (part==='chest') return false;
        v.set(side*phase,part==='tip' ? 1 : .5,.25);
        return true;
      },
    } as StrikeFigure;
    expect(figurePoint(figure,'tip',1,1,out)).toBe(true);
    expect(out.toArray()).toEqual([8,8,0]);
    expect(figurePoint(figure,'hand',.5,-1,out)).toBe(true);
    expect(out.toArray()).toEqual([11,5.5,0]);
    expect(figurePoint(figure,'chest',1,0,out)).toBe(true);
    expect(out.x).toBe(10);
    expect(out.y).toBeCloseTo(5.65);
  });
});
