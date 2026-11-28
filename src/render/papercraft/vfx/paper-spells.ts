// Elemental paper bursts for King powers and cards, as data. 'paper-burst' is the base: a die-cut star gathers on the
// target, a 3-layer burst pops, cut-paper bits scatter, a shock ring runs over the tile, the target flashes. The four
// skins change colours and cuts only. They need only 'target' and 'victimFoot' anchors (a toSquare is enough).
import type { PaperTimelineSpec } from './PaperVfx';

export const paperBurst: PaperTimelineSpec = {
  id: 'paper-burst',
  beats: { cast: 0, impact: 260 },
  tracks: [
    { id: 'gather', type: 'star', beat: 'impact', anchor: 'target', fromMs: -260, toMs: 20, size: [0.15, 0.8], points: 6, spin: -5, colours: { face: '#e2ae45', core: '#fff3d8', deep: '#a8741f' } },
    { id: 'burst', type: 'stack', beat: 'impact', anchor: 'target', fromMs: 0, toMs: 340, points: 8, scale: 1.4, colours: ['#fbf3df', '#e2ae45', '#fffaf0'] },
    { id: 'bits', type: 'bits', beat: 'impact', anchor: 'target', cut: 'confetti', count: 14, speed: [0.5, 1.05], upBoost: 1.0, life: [0.5, 0.9], size: [0.09, 0.16], gravity: 2.0, colours: ['#fff3d8', '#e2ae45', '#f5e6c2'] },
    { id: 'ring', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: 380, radius: [0.4, 2.0], colours: { face: '#efe0c2' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 140, flash: 0.9, colour: '#fff6e2' },
  ],
};

export const frostBurst: PaperTimelineSpec = {
  id: 'frost-burst',
  extends: 'paper-burst',
  tracks: [
    { id: 'gather', colours: { face: '#9fc7d9', core: '#f2f8fa', deep: '#4f7f98' } },
    { id: 'burst', colours: ['#eef6f8', '#9fc7d9', '#f7fbfc'] },
    { id: 'bits', cut: 'flake', gravity: 0.6, drag: 2.4, colours: ['#f2f8fa', '#bfdce8', '#8fb8cc'] },
    { id: 'ring', colours: { face: '#d7e8ee' } },
    { id: 'hitflash', colour: '#e8f4f8' },
  ],
};

export const holyBurst: PaperTimelineSpec = {
  id: 'holy-burst',
  extends: 'paper-burst',
  tracks: [
    { id: 'gather', points: 8, colours: { face: '#f0cf6a', core: '#fffaf0', deep: '#b8923a' } },
    { id: 'burst', points: 12, colours: ['#fffaf0', '#f0cf6a', '#fff3d8'] },
    { id: 'bits', cut: 'streak', upBoost: 1.6, gravity: 0.4, colours: ['#fffaf0', '#f0cf6a', '#f7e7b4'] },
    { id: 'ring', colours: { face: '#f5e6c2' } },
    { id: 'hitflash', colour: '#fff8e6' },
  ],
};

export const shadowBurst: PaperTimelineSpec = {
  id: 'shadow-burst',
  extends: 'paper-burst',
  tracks: [
    { id: 'gather', spin: 5, colours: { face: '#5a4a6e', core: '#b9a8cc', deep: '#2e2440' } },
    { id: 'burst', colours: ['#8a7a9e', '#4a3c5e', '#c8bcd6'] },
    { id: 'bits', cut: 'disc', gravity: -0.2, drag: 2.2, life: [0.7, 1.2], colours: ['#4a3c5e', '#6e5e84', '#2e2440'] },
    { id: 'ring', colours: { face: '#7a6c8c' } },
    { id: 'hitflash', colour: '#d6cce0' },
  ],
};

export const emberBurst: PaperTimelineSpec = {
  id: 'ember-burst',
  extends: 'paper-burst',
  tracks: [
    { id: 'gather', colours: { face: '#e8501c', core: '#ffd27a', deep: '#8c2a10' } },
    { id: 'burst', colours: ['#ffe2a8', '#e8501c', '#fff0c8'] },
    { id: 'bits', colours: ['#ffcf6a', '#e8501c', '#b8322a'] },
    { id: 'embers', type: 'bits', beat: 'impact', anchor: 'target', fromMs: 40, cut: 'disc', count: 10, speed: [0.12, 0.3], upBoost: 2.4, life: [0.8, 1.3], size: [0.05, 0.09], gravity: -0.12, drag: 1.2, glow: 1.3, colours: ['#ffcf6a', '#ff7a2a', '#e8501c'] },
    { id: 'ring', colours: { face: '#e8b48a' } },
    { id: 'hitflash', colour: '#ffe2b8' },
  ],
};

export const PAPER_SPELLS: readonly PaperTimelineSpec[] = [paperBurst, frostBurst, holyBurst, shadowBurst, emberBurst];
