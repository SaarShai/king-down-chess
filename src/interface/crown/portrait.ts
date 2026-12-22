import type { KingName } from '../../rules/engine';
import { layer, type Animate } from './camera';

/** Cut on the hit. A slow connection keeps the standing pose instead of
 * swapping in the portrait after the weapon has already passed. */
export function portrait(scene: HTMLElement, king: KingName, dark: boolean, animate: Animate, start: number, pace: number) {
  const shot = layer(scene, 'portrait');
  const face = new Image();
  face.alt = '';
  face.decoding = 'async';
  face.src = `/ui/crown/${king.toLowerCase()}-${dark ? 'b' : 'w'}.webp`;
  void face.decode().then(() => {
    if (shot.isConnected && performance.now() - start < 820 * pace) {
      shot.append(face);
      shot.dataset.ready = '';
    }
  }).catch(() => {});
  animate(shot, [
    { opacity: 1, transform: 'scale(1.02)' }, { opacity: 1, transform: 'scale(1.32)', offset: .96 },
    { opacity: 0, transform: 'scale(1.34)' },
  ], 750, 645, 'ease-in');
  const sword = layer(scene, 'cut');
  animate(sword, [
    { transform: 'translateX(-80%) scaleY(.03)', opacity: 0 },
    { transform: 'translateX(-25%) scaleY(.14)', opacity: 1, offset: .24 },
    { transform: 'translateX(4%) scaleY(1)', opacity: 1, offset: .47 },
    { transform: 'translateX(30%) scaleY(.18)', opacity: .66, offset: .67 },
    { transform: 'translateX(77%) scaleY(.01)', opacity: 0 },
  ], 1130, 490);
}
