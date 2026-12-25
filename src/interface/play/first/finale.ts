import { showMate } from '../../crown/ending';
import { fallenArtOf } from '../../../render/papercraft/PaperDefeat';
import { reducedMotion } from '../fx';
import { shortFall } from './short-fall';
import './finale.css';

/** Paper and Pixel figures share the stone board. Only the flat Pixel fallback
 * has its own ending. Check the mounted renderer, including after context loss. */
export function playsCloseUp(engine: string | undefined, view: string, still: boolean) {
  return engine !== 'pixel' && view !== 'symbols' && !still;
}

/** Decode only the defending king, while the player still has a move to make. */
let warmed: HTMLImageElement[] = [];
const decoded = new WeakSet<HTMLImageElement>();
export function prepareFall(king: string) {
  if (reducedMotion() || document.hidden) return;
  void import('../../crown/fall').catch(() => {});
  const face = king.replace(/^king-/, '');
  // The cut needs the two poses and crown in its first beat. Scenery can follow.
  const pose = 'bow-' + face;
  const fallen = fallenArtOf(face.slice(0, -2));
  const names = [pose, 'coronet', 'blade', 'triumph', 'causeway', face, 'relics'];
  if (fallen) names.unshift(fallen);
  warmed = names.map(name => {
    const url = name === fallen ? name : '/ui/crown/' + name + '.webp';
    const ready = warmed.find(img => img.getAttribute('src') === url);
    if (ready) return ready;
    const image = new Image();
    if (name === fallen) image.crossOrigin = 'anonymous';
    image.fetchPriority = name === fallen || name === pose || name === 'coronet' ? 'high' : 'low';
    image.src = url;
    void image.decode().then(() => decoded.add(image), () => { warmed = warmed.filter(item => item !== image); });
    return image;
  });
}

type Scene = Omit<Parameters<typeof showMate>[0], 'won' | 'skip'>;

export function canCut({ king, dark }: Pick<Scene, 'king' | 'dark'>, ready: (url: string) => boolean) {
  return ready('/ui/crown/bow-' + king.toLowerCase() + (dark ? '-b' : '-w') + '.webp') && ready('/ui/crown/coronet.webp');
}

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
  const ready = (url: string) => warmed.find(image => image.getAttribute('src') === url && decoded.has(image));
  const full = canCut(scene, url => !!ready(url));
  const settle = window.setTimeout(land, (full ? 1140 : 825) * pace);
  const limit = window.setTimeout(() => finish(true), (full ? 4380 : 2090) * pace);
  const options = { ...scene, won: true, skip: () => finish(true) };
  const close = full ? showMate(options) : shortFall(options, ready);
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
