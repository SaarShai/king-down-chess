import { showMate } from '../../crown/ending';
import { reducedMotion } from '../fx';
import './finale.css';

/** Decode only the defending king, while the player still has a move to make. */
let warmed: HTMLImageElement[] = [];
export function prepareFall(king: string) {
  if (reducedMotion() || document.hidden) return;
  void import('../../crown/fall').catch(() => {});
  const face = king.replace(/^king-/, '');
  const names = ['causeway', 'blade', 'coronet', 'triumph', 'relics', face, 'bow-' + face];
  warmed = names.map(name => {
    const url = '/ui/crown/' + name + '.webp';
    const ready = warmed.find(img => img.getAttribute('src') === url);
    if (ready) return ready;
    const image = new Image();
    image.fetchPriority = 'low';
    image.src = url;
    void image.decode().catch(() => { warmed = warmed.filter(item => item !== image); });
    return image;
  });
}

type Scene = Omit<Parameters<typeof showMate>[0], 'won' | 'skip'>;

/** The puzzle has no crowned result card. Settle the actual figure under the close-up,
 * even if the player skips it, then reveal the puzzle's own controls. */
export function puzzleFall(scene: Scene, kneel: () => void) {
  const { screen, fast } = scene;
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'first-skip';
  skip.setAttribute('aria-label', 'Skip checkmate');
  screen.append(skip);
  skip.focus({ preventScroll: true });
  let down = false, closed = false;
  const land = () => { if (!down) { down = true; kneel(); } };
  const pace = fast ? .66 : 1;
  const settle = window.setTimeout(land, 1140 * pace);
  const limit = window.setTimeout(() => finish(true), 4380 * pace);
  const close = showMate({ ...scene, won: true, skip: () => finish(true) });
  function finish(reveal: boolean) {
    if (closed) return;
    closed = true;
    clearTimeout(settle); clearTimeout(limit);
    skip.remove();
    close(false);
    if (!reveal) return;
    land();
    screen.dispatchEvent(new Event('puzzle-fall'));
    document.querySelector<HTMLElement>('.kd-learn-cheer button, .kd-daily-next-puzzle, .first-actions .table-primary')?.focus({ preventScroll: true });
  }
  return () => finish(false);
}
