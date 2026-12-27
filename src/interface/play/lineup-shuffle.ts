import { Vector3 } from 'three';
import { stages, type Figure, type Stage } from '../../render/papercraft/Muster';
import { BOARD_Y, squareToWorld, TILE_SIZE } from '../../render/papercraft/types';
import { LETTERS } from '../../rules/engine';
import type { Pace } from '../board-api';
import { at, DOTS, F, plan, type Kind, type Way } from './lineup-way';

interface Actor { way: Way; side: 0 | 1; card: Figure; old?: Figure; landed: number }
/** The shuffle of lineup-way.ts on the board. The table already holds the new position. This only borrows its figures, as the entrance of the armies does (muster), so any press ends it at the place where it had to end.
 * Plays the way from the old row to the new one on the board that already shows the new one. Without figures (Symbols, a board without them) or without motion nothing happens: the row has changed. */
export function shuffle(board: HTMLElement, from: string, to: string, kind: Kind, motion: Pace): void {
  const stage = stages.get(board); if (!stage || from === to || motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;
  stage.finish?.(); if (!stage.begin()) return;
  const ways = plan(from, to, kind), actors: Actor[] = [], speed = motion === 'fast' ? .62 : 1;
  for (const side of [0, 1] as const) for (const way of ways) {
    const card = stage.cards.get(side * 56 + way.file); if (!card || !way.legs.length) continue;
    actors.push({ way, side, card, landed: 0, ...way.was && { old: stage.extra(side * 56 + way.file, LETTERS.indexOf(way.was) | side << 4) } });
  }
  const { scene } = stage, places = ([0, 1] as const).map(side => placer(stage, side)), last = Math.max(0, ...actors.flatMap(({ way }) => way.legs.map(leg => leg.end))) + 3 * F, start = performance.now(); let frame = 0;
  const finish = () => {
    if (stage.finish !== finish) return; stage.finish = undefined; cancelAnimationFrame(frame);
    for (const { card, side, way, old } of actors) { if (old) stage.drop(old); card.piece.root.visible = true; delete card.piece.root.userData.walks; const { x, z } = squareToWorld(side * 56 + way.file, scene.flipped); card.piece.setWorldPos(x, BOARD_Y, z); }
    scene.markShadowsDirty(); scene.requestRender();
  };
  const draw = () => {
    if (stage.finish !== finish) return; const ms = (performance.now() - start) / speed; if (!board.isConnected || ms >= last) { finish(); return; }
    for (const actor of actors) {
      const { way, side, card, old } = actor, now = at(way, ms), first = now.piece !== way.piece, piece = first ? old!.piece : card.piece;
      if (old) { old.piece.root.visible = first; card.piece.root.visible = !first; }
      // What a power lays round a piece waits until the piece stands.
      card.piece.root.userData.walks = ms < way.legs.at(-1)!.end;
      const { x, y, z } = places[side](now.file, now.lift, now.near); piece.setWorldPos(x, y, z);
      for (; actor.landed < way.legs.length && ms >= way.legs[actor.landed].end; actor.landed++) stage.dust(side * 56 + way.legs[actor.landed].to);
    }
    scene.markShadowsDirty(); scene.requestRender(); frame = requestAnimationFrame(draw);
  };
  stage.finish = finish; draw();
}
/** From a place on the row in dots to a place on the board. The board leans away from the eye, so a dot upwards is measured on the screen. */
function placer({ scene }: Stage, side: 0 | 1): (file: number, lift: number, near: number) => { x: number; y: number; z: number } {
  const from = squareToWorld(side * 56, scene.flipped), to = squareToWorld(side * 56 + 7, scene.flipped), rank = squareToWorld(3, scene.flipped), beside = squareToWorld(4, scene.flipped), here = squareToWorld(side * 56 + 3, scene.flipped);
  const seen = (x: number, y: number, z: number) => scene.boardGroup.localToWorld(new Vector3(x, y, z)).project(scene.camera), wide = Math.abs(seen(beside.x, BOARD_Y, beside.z).x - seen(rank.x, BOARD_Y, rank.z).x) * scene.camera.aspect;
  const tall = Math.abs(seen(here.x, BOARD_Y + 1, here.z).y - seen(here.x, BOARD_Y, here.z).y), up = wide / DOTS / tall, far = side ? .68 : 1;
  return (file, lift, near) => ({ x: from.x + (to.x - from.x) * file / 7, y: BOARD_Y + lift * far * up, z: from.z + near * (side ? .72 : 1) / DOTS * TILE_SIZE });
}
