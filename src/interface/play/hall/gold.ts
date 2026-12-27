import { drawings } from './drawings';

/** The light never goes backwards. The last nine drawings reveal the keys at 30 Hz. */
export function loadDrawing(previous: number, fraction: number, readyMs?: number): number {
  const next = readyMs === undefined ? Math.min(35, Math.floor(fraction * 36)) : Math.min(45, 36 + Math.floor(readyMs * .03));
  return Math.max(previous, next);
}

// Opacity of the bare stairs, measured against the key faces in drawings 36–45.
const COVER = [1, 1, .976, .842, .681, .452, .272, .091, .012, 0];

/** The first painting and its live buttons occupy the same rectangle. Never delay
 * the game for the light, including when offline or when a press skips the film. */
export function openGold() {
  const root = document.documentElement;
  if (!root.hasAttribute('data-gold-first')) return;
  const phone = root.hasAttribute('data-hall-phone'), folder = '/ui/lands/home/' + (phone ? 'phone/hall/' : '');
  const canvas = document.createElement('canvas');
  canvas.className = 'hall-light';
  canvas.ariaHidden = 'true';
  canvas.width = phone ? 585 : 718;
  canvas.height = phone ? 1266 : 937;
  document.body.append(canvas);
  let frame = 0, raf = 0, timer = 0, ready = false, stopped = false;
  const events = ['resize', 'pointerdown', 'keydown', 'pagehide', 'hashchange'];
  function stop() {
    stopped = true;
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    for (const event of events) removeEventListener(event, stop, true);
    root.removeAttribute('data-gold-first');
    root.style.removeProperty('--aisle-light');
    canvas.remove();
  }
  for (const event of events) addEventListener(event, stop, true);

  // Count completed loads, never an estimate of the remaining network time.
  const files = phone ? ['hall', 'words', 'down'] : ['hall', 'words', 'down', 'bare'];
  let loaded = 0;
  const art = Promise.all(files.map(async file => {
    const image = new Image();
    image.src = folder + file + '.webp';
    await image.decode();
    loaded++;
  }));
  const light = drawings(canvas, folder + 'light', phone ? 37 : 46);
  void art.catch(stop);
  void light.then(paint => {
    if (stopped) return;
    const start = performance.now();
    let end: number | undefined;
    const tick = (now: number) => {
      if (document.hidden || root.dataset.motion === 'reduce' || document.querySelector('#boot-fault, .platform-message, dialog[open]')) { stop(); return; }
      // Even a cached opening gets the short 0.4 s timeline. A slow one can
      // stop on any confirmed drawing until both the art and the game stand.
      const share = (loaded + 1) / (files.length + 2);
      const short = (now - start) / 400;
      if (ready && short >= 1) end ??= now;
      const next = loadDrawing(frame, Math.min(short, ready ? 1 : share), end === undefined ? undefined : now - end);
      if (next === 45) { stop(); return; }
      if (next !== frame) {
        frame = next;
        canvas.style.background = 'none';
        const cover = COVER[Math.max(0, frame - 36)];
        paint(phone ? Math.min(36, frame) : frame, phone ? 1 : cover);
        if (phone) canvas.style.opacity = String(cover);
        canvas.dataset.drawing = String(frame);
        root.style.setProperty('--aisle-light', String(Math.max(0, Math.min(1, (frame - 14) / 22))));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }, stop);
  return {
    progress() { loaded++; },
    ready() {
      if (stopped) return;
      if (!document.querySelector('.play-home:is([data-hall=hall], [data-hall=phone-hall])')) { stop(); return; }
      timer = window.setTimeout(stop, 1500);
      void art.then(() => { ready = true; }, stop);
    },
    stop,
  };
}
