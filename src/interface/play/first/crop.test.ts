import { expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { guideBounds } from '../board-cursor';
import { DuelLens, duelCrop } from '../../../render/papercraft/vfx/Duel';
import type { PaperSceneHost } from '../../../render/papercraft/types';
import { followCrop } from './crop';

it('pins the target and trail to the camera through a crop, skip and reuse of the same canvas', () => {
  const canvas = {} as HTMLCanvasElement, camera = new PerspectiveCamera(16, .95, 1, 200);
  camera.position.set(0, 80, 38);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const lens = new DuelLens({ camera, renderer: { domElement: canvas } } as PaperSceneHost);
  const layer = { style: {} } as HTMLElement, path = { style: {} } as SVGElement;
  const view = { left: -24, top: 80, width: 492, height: 556 } as DOMRect;
  const grid = { left: 15, top: 160 } as DOMRect;
  guideBounds.set(canvas, { canvas: view, grid });
  const position = new Vector3(4, 0, -3);
  const point = () => {
    const p = position.clone().project(camera);
    return [view.left - grid.left + (1+p.x)*view.width/2, view.top - grid.top + (1-p.y)*view.height/2];
  };
  const release = followCrop(canvas, layer, path);
  const [x, y] = point();
  for (const step of [.25, .5, 1, .33]) {
    lens.start();
    lens.track(step, new Vector3(-3, 0, 2), position, .63, .12, .86, .83);
    lens.finish();
    expect(layer.style.transform).toBe(path.style.transform);
    const [sx, , , sy, dx, dy] = layer.style.transform.slice(7, -1).split(',').map(Number);
    const [u, v] = point();
    expect(sx*x + dx).toBeCloseTo(u, 6);
    expect(sy*y + dy).toBeCloseTo(v, 6);
  }
  lens.reset();
  expect(layer.style.transform).toBe('');
  const leave = followCrop(canvas, path);
  release();
  expect(duelCrop.has(canvas)).toBe(true);
  leave();
  expect(duelCrop.has(canvas)).toBe(false);
});
