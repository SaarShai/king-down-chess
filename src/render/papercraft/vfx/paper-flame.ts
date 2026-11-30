// Flame Shot: a skin of the paper shot, data only. A track with a known id changes that track; a new id adds one.
// No new code path in PaperVfx.ts.
import type { PaperTimelineSpec } from './PaperVfx';

const paperFlame: PaperTimelineSpec = {
  id: 'paper-flame',
  extends: 'paper-shot',
  tracks: [
    { id: 'charge', colours: { face: '#e8501c', core: '#ffd27a', deep: '#8c2a10' } },
    { id: 'bolt', colours: { face: '#f0803a', deep: '#c8441a', core: '#ffe2a8' } },
    { id: 'ribbon', width: 0.5, colours: { face: '#f2a35a', edge: '#8c2a10' } },
    { id: 'burst', colours: ['#ffe2a8', '#e8501c', '#fff0c8'] },
    { id: 'sparks', colours: ['#ffcf6a', '#e8501c', '#b8322a', '#ffe2a8'] },
    { id: 'streaks', colours: ['#ffcf6a', '#ff7a2a'] },
    { id: 'hitflash', colour: '#ffe2b8' },
    { id: 'dust', colours: ['#6a5a50', '#4e423a', '#8a7a6c'] },
    { id: 'embers', type: 'bits', beat: 'contact', anchor: 'impact', fromMs: 40, cut: 'disc', count: 12, speed: [0.12, 0.3], upBoost: 2.4, life: [0.8, 1.3], size: [0.05, 0.09], gravity: -0.12, drag: 1.2, glow: 1.3, colours: ['#ffcf6a', '#ff7a2a', '#e8501c'] },
  ],
};

export default paperFlame;
