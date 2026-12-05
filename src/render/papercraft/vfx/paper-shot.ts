// The Archer's shot as paper, as data: a golden cardstock arrow with a folded ribbon, a 3-layer die-cut burst, paper
// sparks, the victim's hit flash and a board recoil. Every track is a paper primitive of PaperVfx.ts.
// Times: ms from the beat. Beats: ms after the timeline starts (release: the bolt leaves the bow; contact: it lands).
// Sizes: lab units (1 square = 4; PaperVfx scales by UNIT). Colours: ink and cream, never #000 / #fff.
// The capture fall is the scene's job (PaperPieceHandle.triggerHitFallFoldSlide on the 'contact' beat); the dust
// lands on a timed 'land' beat that matches that fall.
import type { PaperTimelineSpec } from './PaperVfx';
import { FEEL, FEEL_PORT } from '../feel-mix';

const AR = FEEL_PORT.archer;

const paperShot: PaperTimelineSpec = {
  id: 'paper-shot',
  beats: { release: 0, contact: AR.flightMs, land: AR.flightMs + 330 },
  arc: AR.arc,
  tracks: [
    { id: 'draw', type: 'lean', beat: 'release', leanAxis: 'z', fromMs: -AR.drawMs, toMs: 0, angle: AR.drawLean },
    { id: 'charge', type: 'star', beat: 'release', anchor: 'bow', fromMs: -AR.chargeMs, toMs: 70, size: [0.2, 1.0], points: 4, spin: 7, colours: { face: '#e2ae45', core: '#fff3d8', deep: '#a8741f' } },
    { id: 'bolt', type: 'bolt', beat: 'release', anchor: 'bow', to: 'impact', fromMs: 0, toMs: 'flight', scale: 1.5, ease: FEEL.archer.flightEase, colours: { face: '#f0c765', deep: '#d7a23a', core: '#fff3d8' } },
    { id: 'ribbon', type: 'ribbon', beat: 'release', fromMs: 0, toMs: 'flight', fadeMs: 170, maxLength: 5, width: AR.trail, colours: { face: '#f3deb0', edge: '#a8741f' } },
    { id: 'burst', type: 'stack', beat: 'contact', anchor: 'impact', fromMs: 0, toMs: 320, points: 10, scale: AR.burst, colours: ['#fbf3df', '#e2ae45', '#fffaf0'] },
    { id: 'sparks', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'confetti', count: 16, speed: [0.55, 1.15], upBoost: 1.0, life: [0.55, 0.95], size: [0.1, 0.18], gravity: 2.4, colours: ['#fff3d8', '#e2ae45', '#f5e6c2', '#c99436'] },
    { id: 'streaks', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'streak', count: 10, speed: [0.8, 1.4], upBoost: 0.7, life: [0.3, 0.55], size: [0.22, 0.34], gravity: 1.2, colours: ['#fff3d8', '#e2ae45'] },
    { id: 'hitflash', type: 'victim', beat: 'contact', fromMs: 0, toMs: 140, flash: AR.flash, colour: '#fff6e2' },
    { id: 'recoil', type: 'recoil', beat: 'contact', anchor: 'bow', to: 'impact', kick: AR.recoil },
    { id: 'dust', type: 'puffs', beat: 'land', anchor: 'victimFoot', count: 9, speed: [0.3, 0.6], upBoost: 0.45, life: [0.45, 0.8], size: [0.2, 0.36], gravity: 0.7, drag: 3.2, colours: ['#d6c8aa', '#c2b190', '#a9977a'] },
  ],
};

export default paperShot;
