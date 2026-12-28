import type { Life } from '../../page/frame';
import { slowLink } from '../../../../render/slow-link';
import { still } from '../../../motion/play';
import type { Ask, HallName, Tell } from './halls.worker';
import { PHONE_ROOM, WIDE_ROOM } from './place';

/** The hall has this long to itself as a still picture. Who walks on through the halls asks for nothing. */
const REST_MS = 700;
/** The halls that this device draws too slowly: they stand still until the page is loaded again. */
const slow = new Set<HallName>();
/** The hall of a king moves (sheet.ts) while his page rests: the painting first, then his light, snow or mist over it, dot on dot. Off with reduced motion, on a slow phone, on a slow line and for a player who saves data; it stands still in a hidden tab. */
export function hallLife(name: HallName, phone: boolean, art: HTMLCanvasElement): Life {
  let worker: Worker | undefined, over: HTMLCanvasElement | undefined, gone = false, rested = false, said = true, due = 0; const place = phone ? PHONE_ROOM : WIDE_ROOM, pen = art.getContext('2d')!;
  const ask = (what: Ask, moved: Transferable[] = []) => worker?.postMessage(what, moved);
  const seen = () => { due = 0; if (!worker) return; const { buffer } = pen.getImageData(place.x, place.y, place.w, place.h).data; ask({ page: buffer as ArrayBuffer }, [buffer as ArrayBuffer]); };
  const run = () => { if (!worker) { if (rested && !document.hidden) start(); return; } const on = !document.hidden && !still(); if (on !== said) ask({ run: said = on }); if (!document.hidden && still()) over?.removeAttribute('data-on'); else if (on && over?.dataset.ready) over.toggleAttribute('data-on', true); };
  const stop = () => { gone = true; clearTimeout(timer); cancelAnimationFrame(due); document.removeEventListener('visibilitychange', run); watch.disconnect(); worker?.terminate(); worker = undefined; over?.remove(); over = undefined; };
  const start = () => {
    if (gone || still() || slow.has(name) || slowLink() || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 3 || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || !HTMLCanvasElement.prototype.transferControlToOffscreen) return;
    over = document.createElement('canvas'); over.className = 'look-life'; over.ariaHidden = 'true'; over.width = place.w; over.height = place.h; Object.assign(over.style, { left: `${place.x}px`, top: `${place.y}px`, width: `${place.w}px`, height: `${place.h}px` }); art.after(over);
    try {
      worker = new Worker(new URL('./halls.worker.ts', import.meta.url), { type: 'module' }); worker.onerror = event => { event.preventDefault(); stop(); };
      worker.onmessage = ({ data }: MessageEvent<Tell>) => { if (data.slow) slow.add(name); if (data.failed) return stop(); if (data.took && over) over.dataset.took = data.took.toFixed(1); if (data.ready && over) { over.dataset.ready = 'true'; run(); } };
      const sheet = over.transferControlToOffscreen(); ask({ run: said = !document.hidden, hall: { name, phone, sheet } }, [sheet]); seen();
    } catch { stop(); }
  };
  // A tab that was hidden at that moment gets its hall when the player comes back.
  const watch = new MutationObserver(run), timer = setTimeout(() => { rested = true; document.addEventListener('visibilitychange', run); watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] }); start(); }, REST_MS);
  // The page draws three times for one press: one look before the next picture is enough.
  return { drawn() { if (worker) due ||= requestAnimationFrame(seen); }, end() { if (over?.hasAttribute('data-on')) pen.drawImage(over, place.x, place.y); stop(); } };
}
