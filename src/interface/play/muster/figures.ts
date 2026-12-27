import type { Stage } from '../../../render/papercraft/Muster';
import { BOARD_Y, squareToWorld, TILE_SIZE } from '../../../render/papercraft/types';
import { A, K, S, typeOf } from '../../../rules/engine';
import type { March } from './plan';

export function figure(stage: Stage, m: March, still: boolean, speed: number) {
  const { scene } = stage;
  const card = m.leaving ? stage.extra(m.square, m.code) : stage.cards.get(m.square)!;
  const p = card.piece, rest = stage.rest(card);
  const type = typeOf(m.code), hero = type === K || (m.own && (type === S || type === A));
  const beast = type === S && m.own && m.from === undefined;
  const at = squareToWorld(m.square, scene.flipped);
  const edge = (m.own ? 1 : -1) * TILE_SIZE * 4.65;
  const origin = m.from === undefined ? { x: at.x, z: edge } : squareToWorld(m.from, scene.flipped);
  const dx = at.x - origin.x, dz = (m.leaving ? edge : at.z) - origin.z;
  const steps = Math.min(5, Math.max(2, Math.round(Math.hypot(dx,dz) / TILE_SIZE * 1.5)));
  const stationary = !dx && !dz;
  let walk: typeof rest | null = null, walking = false, landed = false, live = true;
  // Never wait on a download. The standee steps until its own walk is available.
  if (!still && !stationary && !scene.pixels)
    void stage.walk(card, dx, dz).then(bank => { if (live && !landed) walk = bank; }).catch(() => {});
  function plant() {
    p.root.visible = !m.leaving;
    if (stationary || still) scene.markShadowsDirty();
    if (stationary) return;
    if (still) scene.requestRender();
    else stage.stride(p, dx, steps, 1);
    if (walking) void p.play(rest, { immediate: true });
    if (!m.leaving) p.setWorldPos(at.x, BOARD_Y, at.z);
    walking = false;
  }
  return {
    m, hero, beast, p,
    frame(t: number) {
      if (landed) return;
      if (still || t >= m.end || stationary) {
        if (still && t < m.end && !stationary) {
          p.root.visible = m.from !== undefined;
          if (p.root.visible) p.setWorldPos(origin.x, BOARD_Y, origin.z);
          return;
        }
        plant();
        landed = true;
        if (!still && beast) p.triggerLandingSettle(1.8);
        if (!still && !stationary && !m.leaving && (hero || (m.square & 1) === 0)) stage.dust(m.square);
        return;
      }
      p.root.visible = m.from !== undefined || t >= m.start;
      if (!p.root.visible) return;
      const u = Math.max(0, (t - m.start) / (m.end - m.start));
      if (u && walk && !walking && u < .65) {
        walking = true;
        const durationMs = speed * (m.end - m.start);
        void p.play(walk, { durationMs, elapsedMs: u * durationMs });
      }
      const step = Math.abs(Math.sin(Math.PI * steps * u));
      // The Beast bounds over the last paving stone and lands on both forefeet.
      const bound = beast ? Math.max(0, (u - .44) / .56) : 0;
      const lift = bound ? .35 * Math.sin(Math.PI * bound) : step * (walking ? .025 : .085);
      const k = beast ? u : u * (1.5 - .5*u);
      stage.stride(p, dx, steps, u);
      p.setWorldPos(origin.x + dx*k, BOARD_Y + TILE_SIZE * lift, origin.z + dz*k);
    },
    restore() {
      live = false;
      if (m.leaving) stage.drop(card);
      else if (!landed) plant();
    },
  };
}
export type Actor = ReturnType<typeof figure>;
