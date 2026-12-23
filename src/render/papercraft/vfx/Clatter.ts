import { noiseGen } from '../lib/paper-sound.js';
import { plates } from './PlateFlight';

/** Four small impacts and their quieter skips. Print one mono take in the
 * paper worker. A plate rings at several unrelated frequencies, all short
 * enough for the next move to read through the sound. */
export function plateClatter() {
  const sr = 48000, pcm = new Float32Array(sr*.26), noise = noiseGen(321);
  const tap = (ms: number, pitch: number, gain: number) => {
    const start = Math.round(ms*sr/1000);
    // A short scrape across stone before the curled lip rings.
    let grit = 0, low = 0;
    for (let i=start; i<start+2400 && i<pcm.length; i++) {
      const t = (i-start)/sr;
      grit += .52*(noise()-grit);
      low += .08*(grit-low);
      pcm[i] += gain*((grit-low)*1.25*Math.exp(-t*205)+low*1.97*Math.exp(-t*120));
    }
    // Damped resonances. Low modes die at contact, thin edges ring longer.
    for (const hz of [252,381,549,735,1203,1651,2130,2486,3220,3261,4179,5110,6522]) {
      const w = 2*Math.PI*hz*pitch/sr, r = Math.exp(-(hz<800 ? 148 : 39+noise()*12)/sr);
      const k = 2*r*Math.cos(w), d = r*r, phase = noise()*Math.PI;
      const a = gain*(hz<800 ? .32 : .108)*(1+.34*noise());
      let x = Math.sin(phase)*a, y = Math.sin(phase-w)*a;
      for (let i=start; i<pcm.length; i++) {
        const z = k*x-d*y;
        y = x; x = z;
        pcm[i] += x;
      }
    }
  };
  for (const [i,p] of plates.entries()) {
    const ms = p.landing-plates[0].landing;
    const pitch = 1+noise()*.21, gain = .068/(1+i*.48);
    tap(ms,pitch,gain);
    tap(ms+p.skip,pitch*1.012,.39*gain);
  }
  for (let i=0; i<pcm.length; i++) pcm[i] *= Math.min(1,i/13,(pcm.length-i-1)/480);
  return pcm;
}
