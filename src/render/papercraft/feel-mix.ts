/**
 * The locked game-feel mix (schema king-down-feel-mix/1, locked 2026-12-03): one feel direction for each of the 13
 * moments, with the picked slider values and sound cues of each beat. feel-mix.preset.json is the exported preset;
 * feel-mix.test.ts checks that this module matches it value for value.
 *
 * The board code reads its tuned numbers from here (FEEL and FEEL_PORT), so one file holds the whole mix. A value
 * with no home in the game stays here as data (see FEEL_UNPORTED) until a feature reads it.
 *
 * Units: ms for times, squares (sq) for lengths, rad for lean angles, x for volume, pitch and scale factors.
 */
import { TILE_SIZE } from './types';

export type FeelDirection = 'wood' | 'crisp' | 'story';
export type FeelEasingName = 'inOutCubic' | 'snap' | 'linear' | 'inCubic' | 'softBack' | 'smooth' | 'outQuint' | 'outBack';
export type FeelEndingCue = 'mateImpact' | 'kingDown' | 'streakClear' | 'bossIntro' | 'bossDefeat';

export const FEEL_MIX_SCHEMA = 'king-down-feel-mix/1';
export const FEEL_MIX_LOCKED = '2026-12-03';

/** The 13 moments and the direction picked for each. */
export const FEEL_MOMENTS = [
  { moment: 1, label: 'Pick up and land', direction: 'wood', beats: ['pickup'], newEndingAudio: false },
  { moment: 2, label: 'Capture', direction: 'crisp', beats: ['capture'], newEndingAudio: false },
  { moment: 3, label: 'Archer shot', direction: 'crisp', beats: ['archer'], newEndingAudio: false },
  { moment: 4, label: 'Beast chain', direction: 'crisp', beats: ['beast'], newEndingAudio: false },
  { moment: 5, label: 'Ogre shove', direction: 'crisp', beats: ['ogre'], newEndingAudio: false },
  { moment: 6, label: 'Paladin sacrifice', direction: 'story', beats: ['paladin'], newEndingAudio: false },
  { moment: 7, label: 'King powers (all six)', direction: 'story', beats: ['power-spirit', 'power-shadow', 'power-flame', 'power-frost', 'power-earth', 'power-sky'], newEndingAudio: false },
  { moment: 8, label: 'Cards (deal and play)', direction: 'crisp', beats: ['card-deal', 'card-play'], newEndingAudio: false },
  { moment: 9, label: 'Check', direction: 'crisp', beats: ['check'], newEndingAudio: false },
  { moment: 10, label: 'Checkmate: King Down', direction: 'story', beats: ['checkmate'], newEndingAudio: true },
  { moment: 11, label: 'Daily Puzzle streak', direction: 'story', beats: ['daily-streak'], newEndingAudio: true },
  { moment: 12, label: 'Gauntlet boss intro', direction: 'story', beats: ['boss-intro'], newEndingAudio: true },
  { moment: 13, label: 'Gauntlet boss defeat', direction: 'story', beats: ['boss-defeat'], newEndingAudio: true },
] as const;

/** Each kit's master level and its effect density. */
export const FEEL_KITS = {
  wood: { volume: 1, density: 0.7 },
  crisp: { volume: 1, density: 0.85 },
  story: { volume: 1, density: 1.4 },
} as const;

/** Every beat: its moment, its picked direction, its slider values and its sound cues in order. */
export const FEEL_BEATS = {
  'pickup': { moment: 1, direction: 'wood', label: 'Pick up and land',
    params: { tellMs: 220, dotStaggerMs: 24, travelMs: 900, marksMs: 420, landHitStopMs: 0, dip: 0.01, tileLift: 0.12, tellLift: 0.1, travelEase: 'inOutCubic', hop: 0.06, settle: 0.05, dust: 9, paperVol: 1, tickVol: 0.4, landVol: 0.8 },
    cues: ['lift', 'uiTick', 'step', 'whoosh', 'land', 'place'] },
  'capture': { moment: 2, direction: 'crisp', label: 'Capture',
    params: { windMs: 90, leadMs: 340, followMs: 60, stepInMs: 190, victimMs: 420, hitStopMs: 75, thump: 0.45, flash: 1.2, windLean: 0.06, hop: 0.42, travelEase: 'snap', settle: 0.015, hitVol: 1, paperVol: 0.4, landVol: 0.8, pitch: 1.1 },
    cues: ['lift', 'whoosh', 'step', 'capture', 'fall', 'land', 'place'] },
  'archer': { moment: 3, direction: 'crisp', label: 'Archer shot',
    params: { drawMs: 200, leadMs: 460, flightMs: 120, victimMs: 420, hitStopMs: 90, thump: 0.3, flash: 1.2, recoil: 0.2, drawLean: 0.07, arc: 0, flightEase: 'snap', trail: 0.12, burst: 1, bowVol: 1, hitVol: 1, pitch: 1.12 },
    cues: ['lift', 'bowDraw', 'bowRelease', 'whoosh', 'arrowHit', 'fall', 'place'] },
  'beast': { moment: 4, direction: 'crisp', label: 'Beast chain',
    params: { leadMs: 320, gapMs: 560, shrink: 0.28, glideMs: 200, firstHitStopMs: 50, hitStopGrowMs: 25, thump: 0.4, thumpGrow: 0.25, travelEase: 'snap', hop: 0.24, claws: 3, clawGrow: 2, biteVol: 1, gainGrow: 0.12, pitchStep: 5, snarlVol: 0.6 },
    cues: ['snarl', 'lift', 'whoosh', 'bite', 'fall', 'step', 'place', 'land'] },
  'ogre': { moment: 5, direction: 'crisp', label: 'Ogre shove',
    params: { windMs: 150, slideMs: 220, followMs: 60, stepInMs: 380, hitStopMs: 100, thump: 0.75, recoil: 0.6, windLean: 0.05, skidLean: 0.08, slideEase: 'snap', settle: 0.02, burst: 1.2, dust: 6, crunchVol: 1, shoveVol: 0.7, landVol: 0.8 },
    cues: ['lift', 'whoosh', 'crunch', 'shove', 'place', 'step', 'land'] },
  'paladin': { moment: 6, direction: 'story', label: 'Paladin sacrifice',
    params: { windMs: 360, leapMs: 680, followMs: 340, sacFlashMs: 420, leaveMs: 1300, hitStopMs: 65, sacHitStopMs: 40, thump: 0.85, flash: 1, hop: 1.1, travelEase: 'inCubic', rise: 1.3, glow: 0.9, hitVol: 1, sacVol: 1.1, paperVol: 0.9 },
    cues: ['lift', 'whoosh', 'step', 'capture', 'fall', 'land', 'sacrifice'] },
  'power-spirit': { moment: 7, direction: 'story', label: 'Spirit',
    params: { poseMs: 340, impactMs: 320, burstMs: 560, resultMs: 1040, ringOutMs: 1050, hitStopMs: 50, kick: 0.14, flash: 0.8, moveEase: 'softBack', poseUp: 0.2, fxScale: 1.6, bitsK: 1.4, gatherVol: 1, hitVol: 1.1, pieceVol: 0.9, pitch: 1 },
    cues: ['lift', 'elemGather', 'elemHit', 'land'] },
  'power-shadow': { moment: 7, direction: 'story', label: 'Shadow',
    params: { poseMs: 340, impactMs: 320, burstMs: 500, resultMs: 1040, ringOutMs: 1050, hitStopMs: 50, kick: 0.14, flash: 1.05, moveEase: 'softBack', poseUp: 0.2, fxScale: 1.6, bitsK: 1.4, gatherVol: 1, hitVol: 1.1, pieceVol: 0.9, pitch: 1 },
    cues: ['lift', 'elemGather', 'elemHit', 'fall', 'place'] },
  'power-flame': { moment: 7, direction: 'story', label: 'Flame',
    params: { poseMs: 340, impactMs: 320, burstMs: 530, resultMs: 550, ringOutMs: 1050, hitStopMs: 50, kick: 0.3, flash: 0.95, moveEase: 'softBack', poseUp: 0.2, fxScale: 1.6, bitsK: 1.4, gatherVol: 1, hitVol: 1.1, pieceVol: 0.9, pitch: 1 },
    cues: ['lift', 'elemGather', 'elemHit', 'land', 'place'] },
  'power-frost': { moment: 7, direction: 'story', label: 'Frost',
    params: { poseMs: 340, impactMs: 320, burstMs: 590, resultMs: 1100, ringOutMs: 1050, hitStopMs: 50, kick: 0.14, flash: 0.75, moveEase: 'softBack', poseUp: 0.2, fxScale: 1.6, bitsK: 1.4, gatherVol: 1, hitVol: 1.1, pieceVol: 0.9, pitch: 1 },
    cues: ['lift', 'elemGather', 'elemHit', 'place'] },
  'power-earth': { moment: 7, direction: 'story', label: 'Earth',
    params: { poseMs: 340, impactMs: 320, burstMs: 450, resultMs: 680, ringOutMs: 1050, hitStopMs: 50, kick: 0.5, flash: 0.6, moveEase: 'softBack', poseUp: 0.2, fxScale: 1.6, bitsK: 1.4, gatherVol: 1, hitVol: 1.1, pieceVol: 0.9, pitch: 1 },
    cues: ['lift', 'elemGather', 'whoosh', 'elemHit', 'land', 'place'] },
  'power-sky': { moment: 7, direction: 'story', label: 'Sky',
    params: { poseMs: 340, impactMs: 320, burstMs: 480, resultMs: 600, ringOutMs: 1050, hitStopMs: 50, kick: 0.14, flash: 0.5, moveEase: 'softBack', poseUp: 0.2, fxScale: 1.6, bitsK: 1.4, gatherVol: 1, hitVol: 1.1, pieceVol: 0.9, pitch: 1 },
    cues: ['lift', 'elemGather', 'whoosh', 'elemHit', 'land', 'place'] },
  'card-deal': { moment: 8, direction: 'crisp', label: 'Card deal',
    params: { staggerMs: 190, flickMs: 230, settleMs: 200, fanMs: 180, landHitStopMs: 35, landSquash: 0.08, arc: 0.05, spin: 0, settleRot: 0.02, dealEase: 'snap', cardW: 52, bits: 2, flickVol: 1, tickVol: 0.9, pitchStep: 0.06 },
    cues: ['cardFlick', 'uiTick'] },
  'card-play': { moment: 8, direction: 'crisp', label: 'Card play',
    params: { liftMs: 200, holdMs: 90, travelMs: 260, sealToHitMs: 200, onsetMs: 600, stampHitStopMs: 80, sealSize: 1.6, flash: 0.75, armLift: 14, arc: 0, travelEase: 'snap', frostTint: 0.38, shards: 8, liftVol: 0.9, sealVol: 1, hitVol: 0.9 },
    cues: ['cardLift', 'uiTick', 'whoosh', 'cardSeal', 'elemHit'] },
  'check': { moment: 9, direction: 'crisp', label: 'Check',
    params: { stepMs: 380, gapMs: 40, markInMs: 120, tagDelayMs: 60, holdMs: 320, hitStopMs: 70, thump: 0.2, tagPop: 1.24, flinch: 0.12, shiver: 0.035, tagDrop: 4, tagEase: 'snap', lineAlpha: 0.95, checkVol: 1.35, boardVol: 0.6, pitch: 1.12 },
    cues: ['step', 'land', 'check', 'uiTick'] },
  'checkmate': { moment: 10, direction: 'story', label: 'Checkmate: King Down',
    params: { liftMs: 320, moveMs: 900, pauseMs: 560, revealMs: 1250, riseMs: 640, lineMs: 480, mateHitStopMs: 90, thump: 0.95, fallRate: 1.5, riseEase: 'softBack', scrim: 0.55, bits: 1.4, hitVol: 1, toppleVol: 1, swellVol: 1.1, swellMs: 1600 },
    cues: ['lift', 'step', 'whoosh', 'land', 'mateImpact', 'kingTopple', 'kingDown'] },
  'daily-streak': { moment: 11, direction: 'story', label: 'Daily Puzzle streak',
    params: { moveMs: 520, pauseMs: 520, panelMs: 380, stampGapMs: 460, stampMs: 300, tickGapMs: 80, stampHitStopMs: 50, stampScale: 1.9, stampEase: 'outBack', flourish: 1.2, moveVol: 1, stampVol: 1, tickVol: 0.8, clearVol: 1.1, pitchStep: 1.06 },
    cues: ['uiTick', 'land', 'sealStamp', 'streakTick', 'streakClear'] },
  'boss-intro': { moment: 12, direction: 'story', label: 'Gauntlet boss intro',
    params: { riseMs: 820, pauseMs: 240, unfoldMs: 700, staggerMs: 110, crestDelayMs: 360, crestMs: 480, stompHitStopMs: 60, stompThump: 0.85, scrim: 0.5, riseH: 0.6, unfoldEase: 'softBack', bits: 16, introVol: 1, landVol: 1, tickVol: 0.6 },
    cues: ['whoosh', 'land', 'bossIntro', 'elemGather', 'uiTick'] },
  'boss-defeat': { moment: 13, direction: 'story', label: 'Gauntlet boss defeat',
    params: { liftMs: 280, moveMs: 760, beatMs: 380, bowMs: 420, plateDelayMs: 420, plateMs: 520, pipMs: 190, mateHitStopMs: 75, mateThump: 0.8, landThump: 0.95, bowAngle: 0.5, moveEase: 'softBack', crownBits: 12, hitVol: 1, toppleVol: 1, fanfareVol: 1 },
    cues: ['uiTick', 'check', 'mateImpact', 'kingTopple', 'bossDefeat'] },
} as const;

export type FeelBeatId = keyof typeof FEEL_BEATS;
/** The picked slider values of each beat (FEEL.capture.hitStopMs ...). */
export const FEEL: { readonly [K in FeelBeatId]: (typeof FEEL_BEATS)[K]['params'] } =
  Object.fromEntries(Object.entries(FEEL_BEATS).map(([id, beat]) => [id, beat.params])) as never;

/** The warm ending voices of moments 10 to 13 (sfx-endings.ts plays them). */
export const FEEL_ENDING_AUDIO = {
  moments: [10, 11, 12, 13],
  kit: 'story',
  voices: 'warm',
  cues: ['mateImpact', 'kingDown', 'streakClear', 'bossIntro', 'bossDefeat'],
} as const satisfies { moments: readonly number[]; kit: FeelDirection; voices: string; cues: readonly FeelEndingCue[] };

/** The easing curves of the mix, u in 0..1. */
export const FEEL_EASINGS: Readonly<Record<FeelEasingName, (u: number) => number>> = {
  inOutCubic: u => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2),
  snap: u => (u < 0.18 ? 0.06 * (u / 0.18) ** 2 : 0.06 + 0.94 * (1 - (1 - (u - 0.18) / 0.82) ** 4)),
  linear: u => u,
  inCubic: u => u ** 3,
  softBack: u => back(u, 1.1),
  smooth: u => u * u * (3 - 2 * u),
  outQuint: u => 1 - (1 - u) ** 5,
  outBack: u => back(u, 1.9),
};
function back(u: number, s: number): number { return 1 + (s + 1) * (u - 1) ** 3 + s * (u - 1) ** 2; }
/** The easing of a beat's easing parameter. */
export const feelEase = (name: FeelEasingName): ((u: number) => number) => FEEL_EASINGS[name];

const {
  pickup, capture, archer, beast, ogre, paladin, check, checkmate,
  'power-spirit': powerSpirit, 'power-shadow': powerShadow, 'power-flame': powerFlame,
  'power-frost': powerFrost, 'power-earth': powerEarth, 'power-sky': powerSky,
  'card-play': cardPlay, 'daily-streak': dailyStreak, 'boss-intro': bossIntro, 'boss-defeat': bossDefeat,
} = FEEL;
const sq = (squares: number) => squares * TILE_SIZE;
const round = (n: number) => Math.round(n);

/**
 * The mix in the game's own units, at the address of each port. Each entry names the game value it sets. Where two
 * moments share one game value, the comment names the moment that wins.
 */
export const FEEL_PORT = {
  // Moment 1, pick up and land (Wood & Paper).
  /** TIMING.walkMax: the longest walk (checkmate.moveMs is the same 900 ms). */
  walkMaxMs: pickup.travelMs,
  /** PaperBoardScene.MAX_TILE_LIFT (world units). */
  tileLift: sq(pickup.tileLift),
  /** Piece card lift when picked up / selected (world units). */
  tellLift: sq(pickup.tellLift),
  /** PaperBoardScene.TILE_DIP.depth (world units). */
  tileDip: sq(pickup.dip),
  /** The Rook's small walk arc (sq): a walking piece has no hop of its own. */
  rookWalkHop: pickup.hop,
  /** AnimatedPaperPiece.LANDING_SETTLE.lean (rad) at strength 1. */
  landingSettle: pickup.settle,
  /** landing-dust puffs. */
  landingDust: pickup.dust,
  /** PaperFoley gain. */
  paperFoleyGain: pickup.paperVol,
  /** The land-thump cue volume (ogre.landVol is the same 0.8). */
  landThumpVolume: pickup.landVol,

  // Moment 2, capture (Crisp Tabletop): the Knight.
  knight: {
    windupMs: capture.windMs, contactMs: capture.leadMs - capture.windMs,
    hitStopMs: capture.hitStopMs, cameraThump: capture.thump, hopRatio: capture.hop,
    stepInMs: capture.stepInMs, followMs: capture.followMs, flash: capture.flash,
    /** LANDING_SETTLE strength for the Knight (its settle over the base settle). */
    settleStrength: capture.settle / pickup.settle,
    landVolume: capture.landVol,
  },
  /** The painted collapse of a captured piece (COLLAPSE_MS; archer.victimMs is the same 420 ms). */
  collapseMs: capture.victimMs,
  /** The capture cue's volume and pitch. */
  captureVolume: capture.hitVol,
  capturePitch: capture.pitch,
  /** The foley flap of a capture, over the base paper gain. */
  captureFlapScale: capture.paperVol / pickup.paperVol,

  // Moment 3, the Archer's shot (Crisp Tabletop).
  archer: {
    drawMs: archer.drawMs, flightMs: archer.flightMs,
    /** Charge wind-up before release so timelineLeadMs + flightMs === archer.leadMs (460 ms). */
    chargeMs: archer.leadMs - archer.flightMs,
    hitStopMs: archer.hitStopMs, cameraThump: archer.thump,
    flash: archer.flash, recoil: archer.recoil, drawLean: archer.drawLean,
    /** paper-shot arc (lab units, 1 sq = 4). */
    arc: archer.arc * 4, trail: archer.trail, burst: archer.burst, bowVolume: archer.bowVol, hitVolume: archer.hitVol,
  },

  // Moment 4, the Beast chain (Crisp Tabletop).
  beast: {
    windupMs: beast.leadMs - (capture.leadMs - capture.windMs), glideMs: beast.glideMs, glideHop: beast.hop,
    hitStopMs: [0, 1, 2].map(i => beast.firstHitStopMs + i * beast.hitStopGrowMs),
    cameraThump: [0, 1, 2].map(i => +(beast.thump + i * beast.thumpGrow).toFixed(3)),
    claws: [0, 1, 2].map(i => beast.claws + i * beast.clawGrow),
    biteVolume: beast.biteVol, biteGainStep: beast.gainGrow, bitePitchStep: beast.pitchStep, snarlVolume: beast.snarlVol,
  },

  // Moment 5, the Ogre's shove (Crisp Tabletop).
  ogre: {
    /** Ogre slam contact lead: windup (60) + contact (90) = ogre.windMs (150 ms). */
    windupMs: 60, contactMs: ogre.windMs - 60, landMs: ogre.windMs + 50,
    slideMs: ogre.slideMs, followMs: ogre.followMs, stepInMs: ogre.stepInMs, hitStopMs: ogre.hitStopMs, cameraThump: ogre.thump,
    recoil: ogre.recoil, skidLean: ogre.skidLean, burst: ogre.burst, dust: ogre.dust, crunchVolume: ogre.crunchVol,
    settleStrength: ogre.settle / pickup.settle,
  },

  // Moment 6, the Paladin's sacrifice (Storybook Drama).
  paladin: {
    windupMs: paladin.windMs - (capture.leadMs - capture.windMs), leapMs: paladin.leapMs, followMs: paladin.followMs, sacFlashMs: paladin.sacFlashMs,
    /** The Paladin's painted collapse: leaveMs less the hold and the fade. */
    collapseMs: paladin.leaveMs - 120 - 220,
    hitStopMs: paladin.hitStopMs, sacHitStopMs: paladin.sacHitStopMs, cameraThump: paladin.thump, flash: paladin.flash,
    hopRatio: paladin.hop, glow: paladin.glow, sacrificeVolume: paladin.sacVol,
  },

  // Moment 7, King powers (Storybook Drama).
  king: {
    hitStopMs: powerShadow.hitStopMs,
  },
  powers: {
    spirit: {
      impactMs: powerSpirit.impactMs, burstMs: powerSpirit.burstMs, holyOnsetS: powerSpirit.resultMs / 1000,
      flash: powerSpirit.flash, burstScale: +(1.6 * powerSpirit.fxScale).toFixed(2), streaks: round(12 * powerSpirit.bitsK),
      hitVol: powerSpirit.hitVol, pieceVol: powerSpirit.pieceVol, pitch: powerSpirit.pitch, moveEase: powerSpirit.moveEase,
    },
    shadow: {
      impactMs: powerShadow.impactMs, burstMs: powerShadow.burstMs,
      flash: powerShadow.flash, riftRadius: +(1.7 * powerShadow.fxScale).toFixed(2), motes: round(14 * powerShadow.bitsK),
      hitVol: powerShadow.hitVol, pieceVol: powerShadow.pieceVol, pitch: powerShadow.pitch,
    },
    flame: {
      impactMs: powerFlame.impactMs, burstMs: powerFlame.burstMs, scorchMs: powerFlame.resultMs,
      kick: powerFlame.kick, flash: powerFlame.flash, tonguesScale: +(1.5 * powerFlame.fxScale).toFixed(2), petals: round(12 * powerFlame.bitsK),
      hitVol: powerFlame.hitVol, pieceVol: powerFlame.pieceVol, pitch: powerFlame.pitch, moveEase: powerFlame.moveEase,
    },
    frost: {
      impactMs: powerFrost.impactMs, burstMs: powerFrost.burstMs, freezeOnsetS: powerFrost.resultMs / 1000,
      flash: powerFrost.flash, crystalScale: +(1.4 * powerFrost.fxScale).toFixed(2), shards: round(12 * powerFrost.bitsK),
      hitVol: powerFrost.hitVol, pitch: powerFrost.pitch, moveEase: powerFrost.moveEase,
    },
    earth: {
      impactMs: powerEarth.impactMs, burstMs: powerEarth.burstMs, crackMs: powerEarth.resultMs,
      kick: powerEarth.kick, flash: powerEarth.flash, clodScale: +(1.3 * powerEarth.fxScale).toFixed(2), wedges: round(12 * powerEarth.bitsK),
      hitVol: powerEarth.hitVol, pieceVol: powerEarth.pieceVol, pitch: powerEarth.pitch, moveEase: powerEarth.moveEase,
    },
    sky: {
      impactMs: powerSky.impactMs, burstMs: powerSky.burstMs, ringMs: powerSky.resultMs,
      flash: powerSky.flash, windRadius: +(2.0 * powerSky.fxScale).toFixed(2), clouds: round(14 * powerSky.bitsK),
      hitVol: powerSky.hitVol, pitch: powerSky.pitch, moveEase: powerSky.moveEase,
    },
  },

  // Moment 8, Cards (Crisp Tabletop).
  cardPlay: {
    sealToHitMs: cardPlay.sealToHitMs,
    onsetS: cardPlay.onsetMs / 1000,
    flash: cardPlay.flash,
    frostTint: cardPlay.frostTint,
    shards: cardPlay.shards,
  },

  // Moment 9, Check (Crisp Tabletop).
  check: {
    tagDelayMs: check.tagDelayMs,
    holdMs: check.holdMs,
    tagPop: check.tagPop,
    tagDrop: check.tagDrop,
    lineAlpha: check.lineAlpha,
    volume: check.checkVol,
    pitch: check.pitch,
  },

  // Moments 10 to 13, Endings (Storybook Drama + warm voices).
  /** The bow's camera thump at the knee (boss-defeat.landThump is the same 0.95). */
  bowThump: checkmate.thump,
  /** The painted bow's fall length multiplier (1.5x for Storybook Drama). */
  bowLengthScale: checkmate.fallRate,
  /** The crown flutter: 6 pieces x bits (boss-defeat.crownBits 12 is the boss's; the shared site takes moment 10). */
  crownPieces: round(6 * checkmate.bits),
  endings: {
    mateImpact: { volume: checkmate.hitVol, weight: 1 },
    kingDown: { volume: checkmate.swellVol, dur: checkmate.swellMs / 1000 },
    streakClear: { volume: dailyStreak.clearVol, pitch: dailyStreak.pitchStep },
    bossIntro: { volume: bossIntro.introVol, dur: bossIntro.unfoldMs / 1000 },
    bossDefeat: { volume: bossDefeat.fanfareVol, dur: (bossDefeat.plateMs + 5 * bossDefeat.pipMs) / 1000 },
    toppleVolume: checkmate.toppleVol,
  },
} as const;
