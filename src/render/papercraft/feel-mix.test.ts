import { describe, expect, it } from 'vitest';
import preset from './feel-mix.preset.json';
import {
  FEEL, FEEL_BEATS, FEEL_EASINGS, FEEL_ENDING_AUDIO, FEEL_KITS, FEEL_MIX_LOCKED, FEEL_MIX_SCHEMA, FEEL_MOMENTS, FEEL_PORT,
  type FeelBeatId, type FeelEasingName,
} from './feel-mix';
import { PIECE_CHOREOGRAPHY, TIMING, beastComboChoreography, planCheckmateBow } from './PaperCombat';
import { LANDING_SETTLE, SKID_LEAN } from './AnimatedPaperPiece';
import { MAX_TILE_LIFT, TILE_DIP } from './PaperBoardScene';
import { COLLAPSE_MS } from './MomentSheets';
import { PAPER_FOLEY_GAIN } from './PaperFoley';
import { CHECK_ONSET_MS } from '../effects/check';
import { DEFAULT_PAPER_TIMELINES, resolvePaperTimeline, timelineLeadMs } from './vfx/PaperVfx';
import { SACRIFICE_HIT } from './PapercraftView';
import { TILE_SIZE } from './types';

describe('feel-mix matches the locked preset JSON', () => {
  it('matches metadata, kit defaults, moments and endingAudio', () => {
    expect(FEEL_MIX_SCHEMA).toBe(preset.schema);
    expect(FEEL_MIX_LOCKED).toBe(preset.locked);
    expect(FEEL_KITS).toEqual(preset.all);
    expect(FEEL_MOMENTS).toHaveLength(13);
    expect(FEEL_MOMENTS).toEqual(preset.moments.map(m => ({
      moment: m.moment,
      label: m.label,
      direction: m.direction.id,
      beats: m.beats,
      newEndingAudio: m.newEndingAudio,
    })));
    expect(FEEL_ENDING_AUDIO).toEqual({
      moments: preset.endingAudio.moments,
      kit: preset.endingAudio.kit,
      voices: preset.endingAudio.voices,
      cues: preset.endingAudio.cues,
    });
  });

  it('matches every beat and cue list, and each kept parameter value, in the JSON', () => {
    const jsonIds = Object.keys(preset.beats).sort();
    const modIds = Object.keys(FEEL_BEATS).sort();
    expect(modIds).toEqual(jsonIds);
    for (const id of jsonIds as FeelBeatId[]) {
      const jsonBeat = preset.beats[id];
      const modBeat = FEEL_BEATS[id];
      expect(modBeat.moment, id).toBe(jsonBeat.moment);
      expect(modBeat.direction, id).toBe(jsonBeat.direction);
      expect(modBeat.label, id).toBe(jsonBeat.label);
      const jsonParams: Record<string, unknown> = jsonBeat.params;
      for (const [key, value] of Object.entries(modBeat.params)) {
        expect(Object.hasOwn(jsonParams, key), `${id}.${key} is in the preset`).toBe(true);
        expect(value, `${id}.${key}`).toEqual(jsonParams[key]);
      }
      expect(FEEL[id], id).toEqual(modBeat.params);
      expect(modBeat.cues, id).toEqual(jsonBeat.cues);
    }
  });

  it('provides every easing named in the JSON with exact endpoints', () => {
    const names = Object.keys(preset.easings).sort();
    expect(Object.keys(FEEL_EASINGS).sort()).toEqual(names);
    for (const name of names as FeelEasingName[]) {
      const fn = FEEL_EASINGS[name];
      expect(fn(0), `${name}(0)`).toBeCloseTo(0, 6);
      expect(fn(1), `${name}(1)`).toBeCloseTo(1, 6);
      expect(Number.isFinite(fn(0.5)), `${name}(0.5)`).toBe(true);
    }
    expect(FEEL_EASINGS.linear(0.37)).toBeCloseTo(0.37, 6);
    expect(FEEL_EASINGS.softBack(0.75)).toBeGreaterThan(0.95);
    expect(FEEL_EASINGS.outBack(0.65)).toBeGreaterThan(1);
    expect(FEEL_EASINGS.snap(0.18)).toBeCloseTo(0.06, 6);
  });
});

describe('game render modules wire their ports from FEEL_PORT', () => {
  const reg = new Map(DEFAULT_PAPER_TIMELINES.map(s => [s.id, s]));
  const tl = (id: string) => resolvePaperTimeline(id, reg);

  it('wires PaperCombat timings, choreography, Beast tiers and checkmate crown bits', () => {
    expect(TIMING.walkMax).toBe(FEEL.pickup.travelMs);
    expect(TIMING.shoveSlide).toBe(FEEL.ogre.slideMs);
    expect(TIMING.chainGlide).toBe(FEEL.beast.glideMs);
    expect(TIMING.sacrificeFlash).toBe(FEEL.paladin.sacFlashMs);

    expect(PIECE_CHOREOGRAPHY.knight.hitStopMs).toBe(FEEL.capture.hitStopMs);
    expect(PIECE_CHOREOGRAPHY.knight.cameraThump).toBe(FEEL.capture.thump);
    expect(PIECE_CHOREOGRAPHY.knight.hopRatio).toBe(FEEL.capture.hop);
    expect(PIECE_CHOREOGRAPHY.knight.stepInMs).toBe(FEEL.capture.stepInMs);
    expect(PIECE_CHOREOGRAPHY.knight.followMs).toBe(FEEL.capture.followMs);

    expect(PIECE_CHOREOGRAPHY.archer.hitStopMs).toBe(FEEL.archer.hitStopMs);
    expect(PIECE_CHOREOGRAPHY.archer.cameraThump).toBe(FEEL.archer.thump);

    expect(PIECE_CHOREOGRAPHY.ogre.hitStopMs).toBe(FEEL.ogre.hitStopMs);
    expect(PIECE_CHOREOGRAPHY.ogre.cameraThump).toBe(FEEL.ogre.thump);
    expect(PIECE_CHOREOGRAPHY.ogre.stepInMs).toBe(FEEL.ogre.stepInMs);
    expect(PIECE_CHOREOGRAPHY.ogre.followMs).toBe(FEEL.ogre.followMs);

    expect(PIECE_CHOREOGRAPHY.paladin.hitStopMs).toBe(FEEL.paladin.hitStopMs);
    expect(PIECE_CHOREOGRAPHY.paladin.cameraThump).toBe(FEEL.paladin.thump);
    expect(PIECE_CHOREOGRAPHY.paladin.hopRatio).toBe(FEEL.paladin.hop);
    expect(PIECE_CHOREOGRAPHY.paladin.leapMs).toBe(FEEL.paladin.leapMs);
    expect(PIECE_CHOREOGRAPHY.paladin.followMs).toBe(FEEL.paladin.followMs);

    expect(PIECE_CHOREOGRAPHY.king.hitStopMs).toBe(FEEL['power-shadow'].hitStopMs);
    expect(PIECE_CHOREOGRAPHY.rook.walkHop).toBe(FEEL.pickup.hop);

    expect([0, 1, 2].map(i => beastComboChoreography(i).hitStopMs)).toEqual([50, 75, 100]);
    expect([0, 1, 2].map(i => beastComboChoreography(i).cameraThump)).toEqual([0.4, 0.65, 0.9]);
    expect(planCheckmateBow('spirit').crownFlutter?.pieces).toBe(FEEL_PORT.crownPieces);
  });

  it('wires board lift/dip, card settle/skid, collapse, foley, sacrifice and check onset', () => {
    expect(MAX_TILE_LIFT).toBeCloseTo(FEEL.pickup.tileLift * TILE_SIZE, 6);
    expect(TILE_DIP.depth).toBeCloseTo(FEEL.pickup.dip * TILE_SIZE, 6);
    expect(LANDING_SETTLE.lean).toBe(FEEL.pickup.settle);
    expect(SKID_LEAN.amount).toBe(FEEL.ogre.skidLean);
    expect(SKID_LEAN.durationMs).toBe(FEEL.ogre.slideMs);
    expect(COLLAPSE_MS).toBe(FEEL.capture.victimMs);
    expect(PAPER_FOLEY_GAIN).toBe(FEEL.pickup.paperVol);
    expect(SACRIFICE_HIT.hitStopMs).toBe(FEEL.paladin.sacHitStopMs);
    expect(CHECK_ONSET_MS).toBe(FEEL.check.holdMs);
  });

  it('wires paper VFX timelines to the locked mix', () => {
    const lunge = tl('paper-lunge');
    expect(timelineLeadMs(lunge)).toBe(FEEL.capture.windMs);
    expect(timelineLeadMs(lunge) + lunge.beats.contact).toBe(FEEL.capture.leadMs);
    expect(lunge.tracks.find(t => t.id === 'hitflash')?.flash).toBe(FEEL.capture.flash);

    const shot = tl('paper-shot');
    expect(shot.beats.contact).toBe(FEEL.archer.flightMs);
    expect(timelineLeadMs(shot) + shot.beats.contact).toBe(FEEL.archer.leadMs);
    expect(shot.arc).toBe(FEEL.archer.arc * 4);
    expect(shot.tracks.find(t => t.id === 'draw')?.fromMs).toBe(-FEEL.archer.drawMs);
    expect(shot.tracks.find(t => t.id === 'draw')?.angle).toBe(FEEL.archer.drawLean);
    expect(shot.tracks.find(t => t.id === 'bolt')?.ease).toBe(FEEL.archer.flightEase);
    expect(shot.tracks.find(t => t.id === 'ribbon')?.width).toBe(FEEL.archer.trail);
    expect(shot.tracks.find(t => t.id === 'burst')?.scale).toBe(FEEL.archer.burst);
    expect(shot.tracks.find(t => t.id === 'recoil')?.kick).toBe(FEEL.archer.recoil);

    const b1 = tl('beast-maul'), b2 = tl('beast-maul-2'), b3 = tl('beast-maul-3');
    expect(timelineLeadMs(b1) + b1.beats.contact).toBe(FEEL.beast.leadMs);
    expect([b1, b2, b3].map(b => b.tracks.find(t => t.id === 'claws')?.count)).toEqual([3, 5, 7]);

    const shove = tl('ogre-shove'), slam = tl('ogre-slam');
    expect(timelineLeadMs(slam) + slam.beats.contact).toBe(FEEL.ogre.windMs);
    expect(shove.tracks.find(t => t.id === 'wedge')?.scale).toBe(FEEL.ogre.burst);
    expect(shove.tracks.find(t => t.id === 'dust')?.count).toBe(FEEL.ogre.dust);
    expect(shove.tracks.find(t => t.id === 'recoil')?.kick).toBe(FEEL.ogre.recoil);
    expect(slam.tracks.find(t => t.id === 'dust')?.count).toBe(FEEL.ogre.dust);
    expect(slam.tracks.find(t => t.id === 'recoil')?.kick).toBe(FEEL.ogre.recoil);

    const lance = tl('paladin-lance'), sac = tl('paladin-sacrifice');
    expect(timelineLeadMs(lance) + lance.beats.contact).toBe(FEEL.paladin.windMs);
    expect(lance.tracks.find(t => t.id === 'hitflash')?.flash).toBe(FEEL.paladin.flash);
    expect(sac.beats.fold).toBe(FEEL.paladin.sacFlashMs);

    expect(tl('landing-dust').tracks.find(t => t.id === 'puffs')?.count).toBe(FEEL.pickup.dust);

    for (const id of ['king-flame', 'king-frost', 'king-mud', 'king-shadow', 'king-spirit', 'king-stratus']) {
      expect(tl(id).beats.impact, id).toBe(FEEL['power-spirit'].impactMs);
      expect(timelineLeadMs(tl(id)), id).toBeCloseTo(0);
    }

    const freeze = tl('card-freeze');
    expect(freeze.beats.impact).toBe(FEEL['card-play'].sealToHitMs);
    expect(freeze.tracks.find(t => t.id === 'shards')?.count).toBe(FEEL['card-play'].shards);
    expect(tl('card-leap').tracks.find(t => t.id === 'recoil')?.kick).toBe(FEEL['power-earth'].kick);
  });
});
