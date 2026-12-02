import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FALL, IMPACT, SWAP } from '../painted/fx-fallen.mjs';
import { flatBack, flatForward } from './CardPose';
import { PIECE_NAMES } from './PaperCombat';
import {
  DEFEAT_LIFE_MS, DEFEAT_MODES, DEFEAT_OF, DEFEAT_UNITS, FALLEN_DESIGNS, FLAT_BACK, FLAT_FORWARD, KING_FLOURISH, SELF_REMOVAL_MS,
  defeatFrame, defeatModeOf, fallenArtOf, kingFallAt, kingFallPlan, selfRemovalFrame,
} from './PaperDefeat';
import { TILE_SIZE } from './types';

const at = (mode: (typeof DEFEAT_MODES)[number], ms: number, dx = 1, dz = 0) => defeatFrame(mode, ms, DEFEAT_LIFE_MS[mode], dx, dz);

describe('capture defeats from the painted board', () => {
  it('each captor deals its own death, and every one of the five deaths is in use', () => {
    for (const p of PIECE_NAMES) expect(DEFEAT_MODES).toContain(defeatModeOf(p));
    expect([...new Set(Object.values(DEFEAT_OF))].sort()).toEqual([...DEFEAT_MODES].sort());
    expect(['paladin', 'rook'].map(p => defeatModeOf(p as never))).toEqual(['crush', 'crush']);
    expect(['pawn', 'knight', 'archer'].map(p => defeatModeOf(p as never))).toEqual(['impale', 'impale', 'impale']);
    expect([defeatModeOf('ogre'), defeatModeOf('beast')]).toEqual(['thrown', 'bite']);
    expect(['queen', 'bishop', 'king'].map(p => defeatModeOf(p as never))).toEqual(['cut', 'cut', 'cut']);
  });

  it('every death starts whole at the contact and is gone at its end', () => {
    for (const mode of DEFEAT_MODES) {
      const first = at(mode, 0), last = at(mode, DEFEAT_LIFE_MS[mode]);
      expect(first.opacity, mode).toBe(1);
      expect(Math.abs(first.lean) + Math.abs(first.rock), mode).toBeLessThan(0.05);
      expect(last.opacity, mode).toBeLessThan(0.02);
      for (let ms = 0; ms <= DEFEAT_LIFE_MS[mode]; ms += 20) {
        const f = at(mode, ms);
        for (const v of [f.lean, f.rock, f.x, f.y, f.z, f.sx, f.sy, f.opacity]) expect(Number.isFinite(v), `${mode} ${ms}`).toBe(true);
      }
    }
  });

  it('crush: flattened under the blow in 70 ms, a small rebound, then it spreads and fades', () => {
    const hit = at('crush', 70), back = at('crush', 125);
    expect(hit.sy).toBeLessThan(0.4);
    expect(hit.sx).toBeGreaterThan(1.25);
    expect(back.sy).toBeGreaterThan(hit.sy);                       // the rebound
    expect(at('crush', 400).sx).toBeGreaterThan(hit.sx);           // it spreads on the floor
    expect(at('crush', 120, 1, 0).x).toBeGreaterThan(0);           // pushed along the blow
  });

  it('impale: driven back along the thrust, then it falls over away from the captor', () => {
    const side = at('impale', DEFEAT_LIFE_MS.impale * 0.6, 1, 0);
    expect(side.x).toBeGreaterThan(0);
    expect(side.rock).toBeLessThan(-0.8);                          // from the left: the top goes to +x (a negative rock)
    expect(at('impale', DEFEAT_LIFE_MS.impale * 0.6, -1, 0).rock).toBeGreaterThan(0.8);
    const toCamera = at('impale', DEFEAT_LIFE_MS.impale * 0.62, 0, 1), away = at('impale', DEFEAT_LIFE_MS.impale * 0.62, 0, -1);
    expect(toCamera.lean).toBeLessThan(-0.8 * FLAT_FORWARD);       // falls forward, toward the camera
    expect(away.lean).toBeGreaterThan(0.8 * FLAT_BACK);            // falls back
    expect(Math.abs(toCamera.rock)).toBeLessThan(1e-9);
  });

  it('thrown: it leaves its square on a low arc, turning over', () => {
    const mid = at('thrown', DEFEAT_LIFE_MS.thrown * 0.5, 0.6, 0.8), end = at('thrown', DEFEAT_LIFE_MS.thrown * 0.6, 0.6, 0.8);
    expect(mid.y).toBeGreaterThan(40 * DEFEAT_UNITS);              // in the air
    expect(Math.hypot(end.x, end.z)).toBeGreaterThan(TILE_SIZE * 0.6);   // off its square
    expect(Math.abs(end.rock)).toBeGreaterThan(1.5);               // the tumble
    expect(end.sx).toBeLessThan(1);
  });

  it('bite: yanked toward the Beast, shaken side to side, then gone into the jaws', () => {
    const pull = at('bite', 80, 1, 0);
    expect(pull.x).toBeLessThan(-10 * DEFEAT_UNITS);               // toward the captor (it came from -x)
    const wags = Array.from({ length: 12 }, (_, i) => Math.sign(at('bite', 20 + i * 25).rock)).filter(Boolean);
    expect(new Set(wags).size).toBe(2);                            // both ways
    expect(at('bite', DEFEAT_LIFE_MS.bite * 0.9).sx).toBeLessThan(0.7);
  });

  it('cut: the two halves part along the slash; the upper one slides off and tips', () => {
    expect(at('crush', 200).split).toBeNull();
    const early = at('cut', 60, 1, 0).split!, late = at('cut', 420, 1, 0).split!;
    expect(early.x).toBeGreaterThan(0);                            // the gap opens at once
    expect(late.x).toBeGreaterThan(early.x);
    expect(late.y).toBeLessThan(0);                                // it slides down the cut
    expect(late.tilt).toBeLessThan(-0.1);
    expect(at('cut', 420, -1, 0).split!.x).toBeLessThan(0);        // the other way for a blow from the right
  });

  it('the Paladin falls back on the King curve and fades as the dust clears', () => {
    expect(Math.abs(selfRemovalFrame(0).lean)).toBe(0);
    expect(selfRemovalFrame(0).opacity).toBe(1);
    const down = selfRemovalFrame(FALL);
    expect(down.lean).toBeGreaterThan(0.95 * FLAT_BACK);
    expect(down.opacity).toBeGreaterThan(0.9);
    expect(selfRemovalFrame(SELF_REMOVAL_MS).opacity).toBeLessThan(0.02);
  });

  it('lays a card flat at any upright lean (?lean=0..56): back and forward, never past the board', () => {
    for (const deg of [0, 22, 28, 32, 56]) {
      const lean = (deg * Math.PI) / 180;
      const T = DEFEAT_LIFE_MS.impale, away = defeatFrame('impale', T * 0.62, T, 0, -1, lean), toCamera = defeatFrame('impale', T * 0.62, T, 0, 1, lean);
      // the hinge ends at -lean - frame.lean: within [-90°, 90°] is on or above the board
      expect(away.lean).toBeGreaterThan(0.8 * flatBack(lean));
      expect(-lean - away.lean).toBeGreaterThanOrEqual(-Math.PI / 2);
      expect(toCamera.lean).toBeLessThan(-0.8 * flatForward(lean));
      expect(-lean - toCamera.lean).toBeLessThanOrEqual(Math.PI / 2);
      const down = selfRemovalFrame(FALL, SELF_REMOVAL_MS, lean).lean;
      expect(down).toBeGreaterThan(0.95 * flatBack(lean));
      expect(-lean - down).toBeGreaterThanOrEqual(-Math.PI / 2);
    }
  });
});

describe('the mated King', () => {
  it('rocks back, falls faster and faster, slams at IMPACT, rebounds and rests flat', () => {
    const plan = kingFallPlan('spirit');
    expect([plan.impactMs, plan.swapMs, plan.restMs]).toEqual([IMPACT, SWAP, FALL]);
    expect(kingFallAt(plan, 60).fall).toBeLessThan(0);
    const early = kingFallAt(plan, 200).fall, late = kingFallAt(plan, 400).fall;
    expect(late - kingFallAt(plan, 380).fall).toBeGreaterThan(kingFallAt(plan, 220).fall - early);   // it speeds up
    expect(kingFallAt(plan, IMPACT).fall).toBeCloseTo(1, 6);
    expect(kingFallAt(plan, IMPACT).landed).toBe(true);
    expect(kingFallAt(plan, IMPACT - 1).landed).toBe(false);
    expect(kingFallAt(plan, IMPACT + 40).fall).toBeLessThan(1);    // the rebound
    expect(kingFallAt(plan, FALL).fall).toBe(1);
  });

  it('his card swaps to the painted lying figure only behind a thick dust veil', () => {
    const plan = kingFallPlan('frost');
    expect(kingFallAt(plan, SWAP - 1).swapped).toBe(false);
    expect(kingFallAt(plan, SWAP).swapped).toBe(true);
    expect(kingFallAt(plan, SWAP).veil).toBeGreaterThan(0.95);
    expect(kingFallAt(plan, IMPACT - 10).veil).toBeLessThan(0.05);
  });

  it('the Mud King falls 15 % slower, on the same curve', () => {
    const mud = kingFallPlan('Mud'), spirit = kingFallPlan('spirit');
    expect(mud.impactMs).toBe(Math.round(IMPACT * 1.15));
    expect(kingFallAt(mud, 300 * 1.15).fall).toBeCloseTo(kingFallAt(spirit, 300).fall, 9);
  });

  it('every King design has its painted lying figure on disk and a flourish', () => {
    expect(FALLEN_DESIGNS.sort()).toEqual(['flame', 'frost', 'mud', 'shadow', 'spirit', 'stratus']);
    for (const d of FALLEN_DESIGNS) {
      expect(fallenArtOf(d)).toMatch(/king-.*\/fallen\.webp$/);
      expect(existsSync(fileURLToPath(new URL(`../../../docs/2d-first-pieces/king-${d}/fallen.webp`, import.meta.url))), d).toBe(true);
      expect(KING_FLOURISH[d]).toBeTruthy();
    }
    expect(fallenArtOf('nobody')).toBeNull();
  });
});
