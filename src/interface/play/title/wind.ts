import { paint } from './flight';

const limit = (n: number) => Math.min(1, Math.max(-1, n));

/** Percentages stay within the extra painted margin at each side. */
export function lean(x: number, y: number) {
  return {
    west: (1 - limit(x)) * 2.05,
    east: (-1 - limit(x)) * 2.05,
    rise: (1 - limit(y)) * .72,
    ledge: -limit(x) * .52,
  };
}

export function wind(scene: HTMLElement, home: HTMLElement) {
  const canvas = document.createElement('canvas');
  canvas.className = 'valley-wind';
  const ctx = canvas.getContext('2d');
  scene.append(canvas);
  let active = false, frame = 0, last = 0, t = 0;
  let neutral: { beta: number; gamma: number } | undefined;
  let next: ReturnType<typeof lean> | undefined;
  const touch = matchMedia('(pointer: coarse)').matches;
  function size() {
    neutral = undefined;
    if (!active || !ctx) return;
    const width = Math.min(1200, Math.round(scene.clientWidth * Math.min(2, devicePixelRatio)));
    if (!width || width === canvas.width && canvas.height === Math.round(width / 3)) return;
    canvas.width = width;
    canvas.height = Math.round(width / 3);
    ctx.setTransform(width / 1440, 0, 0, canvas.height / 480, 0, -336 * canvas.height / 480);
  }
  function draw(now: number) {
    if (!active || !ctx) return;
    if (last) t += Math.min(now - last, 70) / 1000;
    last = now;
    if (next) {
      scene.style.setProperty('--lean-west', next.west + '%');
      scene.style.setProperty('--lean-east', next.east + '%');
      scene.style.setProperty('--rise', next.rise + '%');
      scene.style.setProperty('--ledge', next.ledge + '%');
      next = undefined;
    }
    paint(ctx, t);
    frame = requestAnimationFrame(draw);
  }
  function move(e: PointerEvent) {
    if (active) next = lean(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
  }
  // Only use readings the browser already provides. Never interrupt Play with a permission prompt.
  function tilt({ beta, gamma }: DeviceOrientationEvent) {
    if (!active || beta == null || gamma == null) return;
    neutral ??= { beta, gamma };
    const dx = (gamma - neutral.gamma) / 16, dy = (beta - neutral.beta) / 16;
    const angle = window.screen.orientation?.angle;
    next = angle === 90 ? lean(dy, -dx) : angle === 270 ? lean(-dy, dx) : lean(dx, dy);
  }
  function centre() { next = lean(0, 0); }
  function pause() {
    active = false;
    cancelAnimationFrame(frame);
    window.removeEventListener('deviceorientation', tilt);
  }
  home.addEventListener('pointermove', move, { passive: true });
  home.addEventListener('pointerdown', move, { passive: true });
  home.addEventListener('pointerleave', centre);
  window.addEventListener('resize', size);
  return {
    play(on: boolean) {
      if (active === on) return;
      if (!on) { pause(); return; }
      active = true;
      if (touch) window.addEventListener('deviceorientation', tilt);
      centre(); size(); last = 0; frame = requestAnimationFrame(draw);
    },
    dispose() {
      pause();
      window.removeEventListener('resize', size);
      home.removeEventListener('pointermove', move);
      home.removeEventListener('pointerdown', move);
      home.removeEventListener('pointerleave', centre);
    },
  };
}
