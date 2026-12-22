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
    { opacity: 1, transform: 'scale(1.02)' }, { opacity: 1, transform: 'scale(1.32)', offset: .997 },
    { opacity: 0, transform: 'scale(1.34)' },
  ], 750, 645, 'ease-in');
  const arc = layer(scene, 'arc');
  // A wide slash clears the helmet sooner on landscape screens.
  const exit = innerWidth > innerHeight ? -66 : -45;
  animate(arc, [
    { transform: 'translate(-82%,28%) rotate(5deg)', opacity: 0 },
    { transform: 'translate(-35%,9%) rotate(-3deg)', offset: .28, opacity: 1 },
    { transform: 'translate(-8%,-18%) rotate(-9deg)', offset: .48, opacity: 1 },
    { transform: `translate(16%,${exit}%) rotate(-14deg)`, offset: .66, opacity: .92 },
    { transform: `translate(78%,${exit - 36}%) rotate(-20deg)`, opacity: 0 },
  ], 1110, 506);
  const sword = layer(scene, 'cut');
  animate(sword, [
    { transform: 'translateX(-80%) scaleY(.03)', opacity: 0 },
    { transform: 'translateX(-25%) scaleY(.14)', opacity: 1, offset: .24 },
    { transform: 'translateX(4%) scaleY(1)', opacity: .8, offset: .47 },
    { transform: 'translateX(30%) scaleY(.18)', opacity: .45, offset: .67 },
    { transform: 'translateX(77%) scaleY(.01)', opacity: 0 },
  ], 1130, 490);
}
