/**
 * The look changes. The new world comes through the old one from the finger that chose it: Pixel square by square, Paper in
 * one smooth ring. The browser keeps a picture of the old page (a view transition), so both worlds are whole all the time.
 * A browser without that, a slow load and any touch show the new look at once.
 */
import { onTouch, pixel, still } from './play';
import { CURVE, POSE, TIMES } from './times';
import { seatPlates } from '../play/fx/slides';

/** The control that was pressed changes first, whole; then the squares spread from it. */
const control = () => { const at = document.activeElement; return (at?.closest('.kd-segments') ?? at?.closest('button') ?? at)?.getBoundingClientRect(); };
/** The control stands a little lower or wider in the other look: the plate covers both places. */
const plate = (a: DOMRect, b: DOMRect) => {
  const left = Math.min(a.left, b.left) - 4, top = Math.min(a.top, b.top) - 4, width = Math.max(a.right, b.right) + 4 - left, height = Math.max(a.bottom, b.bottom) + 4 - top;
  return `M${left} ${top}h${width}v${height}h-${width}z`;
};

/** The squares that are open at one pose: a circle from `x`, `y` with a rough, drawn edge. `part` goes from 0 to 1. */
export function squares(width: number, height: number, x: number, y: number, part: number, cell: number): string {
  const far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + cell * 2, reach = far * part;
  let path = '';
  for (let row = 0; row * cell < height; row++) for (let column = 0; column * cell < width; column++) {
    const rough = ((column * 7 + row * 13 + column * row * 5) % 8) / 8 * cell * 2.5;
    if (Math.hypot((column + .5) * cell - x, (row + .5) * cell - y) + rough < reach) path += `M${column * cell} ${row * cell}h${cell}v${cell}h-${cell}z`;
  }
  return `path('${path || 'M0 0'}')`;
}

/** The press that ends the change goes to the page itself, not to the control under the finger: hand the click on. */
export function handOn() {
  addEventListener('click', event => {
    if (event.target === document.documentElement) document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('button, summary, label, a, input')?.click();
  }, { capture: true, once: true });
}

export async function lookChange(change: () => Promise<boolean>): Promise<boolean> {
  if (still() || !document.startViewTransition) return change();
  const from = control(), x = from?.width ? from.left + from.width / 2 : innerWidth / 2, y = from?.width ? from.top + from.height / 2 : innerHeight / 2;
  let done = false;
  const root = document.documentElement;
  const way = document.startViewTransition(async () => {
    root.dataset.changing = '';
    done = await change();
    // An open dialog is up already: the new look must not bring it up a second time.
    for (const dialog of document.querySelectorAll<HTMLElement>('.kd-dialog[open]')) {
      dialog.style.animation = 'none'; dialog.addEventListener('close', () => { dialog.style.animation = ''; }, { once: true });
    }
    // Its own letters first, or the rows move under the squares. The plate of the choice stands already.
    seatPlates(); document.body.getBoundingClientRect();
    await Promise.race([document.fonts.ready, new Promise(go => setTimeout(go, 250))]);
  });
  // The page is a still picture until the new look is there. It must not stand still for long.
  // Until the end the browser gives each press to the page itself, and an open sheet would take it for a press outside and close. The next press is a real one.
  const sheets = [...document.querySelectorAll('dialog[open][closedby=any]')]; for (const sheet of sheets) sheet.setAttribute('closedby', 'closerequest');
  const open = () => { for (const sheet of sheets) sheet.setAttribute('closedby', 'any'); };
  const late = setTimeout(() => way.skipTransition(), 500), forget = onTouch(() => { handOn(); way.skipTransition(); });
  const over = () => { forget(); delete root.dataset.changing; addEventListener('pointerdown', open, { capture: true, once: true }); };
  way.finished.then(over, over);
  way.ready.then(() => {
    const to = control();
    const drawn = pixel(), beats = TIMES.look.pixel / POSE, cell = Math.max(48, Math.ceil(innerWidth / 16 / 8) * 8);
    const frames: Keyframe[] = !done ? [{ opacity: 1 }, { opacity: 1 }] : drawn
      ? Array.from({ length: beats }, (_, i) => { const open = squares(innerWidth, innerHeight, x, y, i / (beats - 1), cell), clipPath = from?.width ? `path('${plate(from, to?.width ? to : from)}${open.slice(6, -2)}')` : open; return [{ clipPath, offset: i / beats }, { clipPath, offset: (i + 1) / beats }]; }).flat()
      : [{ clipPath: `circle(0 at ${x}px ${y}px)` }, { clipPath: `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)` }];
    document.documentElement.animate(frames, { duration: !done ? 1 : TIMES.look[drawn ? 'pixel' : 'paper'], easing: drawn ? 'linear' : CURVE.heavy, pseudoElement: '::view-transition-new(root)' });
  }).catch(() => {});
  try { await way.updateCallbackDone; } finally { clearTimeout(late); }
  return done;
}
