// The heavy melee lunge (Beast, Paladin, any melee capture) as paper, as data: a wind-up lean, a hop onto the
// victim's square, a bold die-cut slash arc at contact, the hit flash, spiral-cut dust puffs and a shock ring on the
// landing tile, and a board slam. The slash shows ~350 ms and sits above the victim so the flash does not hide it.
import type { PaperTimelineSpec } from './PaperVfx';
import { FEEL_PORT } from '../feel-mix';

const { windupMs, contactMs, flash } = FEEL_PORT.knight;

const paperLunge: PaperTimelineSpec = {
  id: 'paper-lunge',
  beats: { leap: 0, contact: contactMs, land: contactMs + 110 },
  tracks: [
    { id: 'windup', type: 'lean', beat: 'leap', fromMs: -windupMs, toMs: 0, angle: 0.22 },
    { id: 'hop', type: 'hop', beat: 'leap', to: 'victimFoot', fromMs: 0, toMs: contactMs + 110, height: 5.5 },
    { id: 'slash', type: 'slash', beat: 'contact', anchor: 'impact', fromMs: -70, toMs: 280, radius: 2.3, sweep: 2.6, width: 0.6, lift: 0.5, colours: { face: '#fbf3df', edge: '#4e3815', core: '#c8382a' } },
    { id: 'hitflash', type: 'victim', beat: 'contact', fromMs: 0, toMs: 130, flash, colour: '#fff6e2' },
    { id: 'dust', type: 'puffs', beat: 'land', anchor: 'victimFoot', count: 16, speed: [0.5, 1.0], upBoost: 0.45, life: [0.6, 1.0], size: [0.24, 0.42], gravity: 0.6, drag: 3.0, colours: ['#d6c8aa', '#c2b190', '#a9977a'] },
    { id: 'shock', type: 'shock', beat: 'land', anchor: 'victimFoot', fromMs: 0, toMs: 420, radius: [0.5, 2.4], colours: { face: '#e6d4b0', edge: '#8d897c' } },
    { id: 'recoil', type: 'recoil', beat: 'land', kick: 0.45, axis: 'y' },
  ],
};

export default paperLunge;
