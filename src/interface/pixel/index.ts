import './fonts.css';
import './skin.css';
import './minis.css';
import './match.css';
import './home.css';
import './screens';
import { dress, undress } from './dress';

/** The side of one drawn pixel in CSS pixels, and of one pixel of the small letters (half of it). Both are whole
 * device pixels, so nothing is blurred. */
function grid() {
  const dpr = devicePixelRatio || 1, fine = Math.max(1, Math.round(dpr)) / dpr, t = Math.abs(fine - 1) <= .16 ? fine : 1;
  const u = t === 1 && Number.isInteger(dpr) ? 2 : t === 1 ? Math.max(1, Math.round(2 * dpr)) / dpr : 2 * t;
  const { style } = document.documentElement;
  style.setProperty('--t', `${t}px`); style.setProperty('--u', `${u}px`);
  watch?.removeEventListener('change', grid);
  watch = matchMedia(`(resolution: ${dpr}dppx)`); // a move to another screen, or a page zoom
  watch.addEventListener('change', grid);
}
let watch: MediaQueryList | undefined;

const load = (fonts: string[]) => Promise.all(fonts.map(font => document.fonts.load(font))).catch(() => {});
/** The letters that every page needs. The page waits a moment for them, so that no word changes its shape in view.
 * The large letters of a result and of a battle come directly after them. */
export const ready = (): Promise<unknown> => Promise.race([
  load(["14px 'KD Text 14'", "700 14px 'KD Text 14'", "16px 'KD Text 16'", "700 16px 'KD Text 16'", "18px 'KD Text 18'", "700 18px 'KD Text 18'",
    "700 22px 'KD Text 22'", "700 18px 'KD Title 18'", "700 24px 'KD Title 24'"]),
  new Promise(done => setTimeout(done, 1500)),
]).then(() => { void load(["700 16px 'KD Title 16'", "700 28px 'KD Title 28'", "700 34px 'KD Title 34'", "700 24px 'KD Text 24'"]); });

/** Put the pixel interface on the page, or take it off. It changes no control, no word and no saved choice. */
export function wear(on: boolean): void {
  const root = document.documentElement;
  if (on === (root.dataset.gui === 'pixel')) return;
  if (on) { grid(); root.dataset.gui = root.dataset.look = 'pixel'; dress(); }
  else { undress(); delete root.dataset.gui; delete root.dataset.look; root.style.removeProperty('--t'); root.style.removeProperty('--u'); watch?.removeEventListener('change', grid); watch = undefined; }
}
