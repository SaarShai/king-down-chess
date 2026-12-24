import { homePainting } from './painting';
import { boardCodeIn } from '../board-first';
import { pixelArt } from '../piece-art';

/** All coordinates refer to the same 1440 × 960 painting, including the smaller phone copy. */
export function valley(home: HTMLElement) {
  const painting = homePainting(home);
  const scene = document.createElement('div');
  scene.className = 'title-valley';
  scene.setAttribute('aria-hidden', 'true');
  for (const name of ['low', 'clouds', 'hills', 'rays', 'dawn', 'west', 'east', 'cliffs', 'haze', 'mist']) {
    const layer = document.createElement('div');
    layer.className = 'valley-' + name;
    if (name === 'west' || name === 'east') {
      const cloth = document.createElement('div');
      cloth.className = name === 'west' ? 'valley-plume' : 'valley-ribbon';
      const sheen = document.createElement('div');
      sheen.className = 'valley-sheen';
      layer.append(cloth, sheen);
      if (name === 'east') {
        const mantle = document.createElement('div');
        mantle.className = 'valley-mantle';
        layer.prepend(mantle);
      }
    }
    scene.append(layer);
  }
  for (const [i, x] of [4, 85, 14, 71, 23, 94, 8, 82, 31, 68, 90, 19].entries()) {
    const fleck = document.createElement('i');
    fleck.className = 'valley-cinder';
    fleck.style.left = x + '%';
    fleck.style.animationDelay = -i * 1.63 + 's';
    scene.append(fleck);
  }
  home.prepend(scene);
  // A second press while the board is loading also skips the camera move.
  home.addEventListener('pointerdown', () => {
    home.toggleAttribute('data-skip-gate', !!home.querySelector('.home-quick[aria-busy=true]'));
  }, { passive: true });
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;
  let effect: ReturnType<typeof import('./wind').wind> | undefined;
  let opening = false, loading = false, ended = false;
  function sync() {
    painting.refresh();
    const cover = home.dataset.table === 'cover' && !pixelArt(); // the drawn valley of the Pixel look stands still
    const lit = !media.matches && root.dataset.motion !== 'reduce';
    const running = cover && lit && !document.hidden && !ended;
    home.toggleAttribute('data-lit', cover && lit);
    home.toggleAttribute('data-still', document.hidden);
    effect?.play(running);
    if (cover && !document.hidden && !opening) {
      opening = true;
      // After a press the board needs the connection: the sky stays painted. Its light also waits until the board code
      // has come, so a press soon after Home shows does not share the line with the sky and its gold (board-first.ts).
      const pressed = () => ended || !!home.querySelector('.home-quick[aria-busy=true], .home-resume[aria-busy=true], .home-quick .play-loading');
      void boardCodeIn().then(() => pressed() ? undefined : import('./sky').then(({ unveil }) => {
        if (!pressed()) return unveil(scene, painting.image);
      }).then(() => { if (!ended) sync(); })).catch(() => { /* Keep the complete dusk painting offline. */ });
    }
    if (running && scene.hasAttribute('data-sky') && !loading) {
      loading = true;
      void import('./wind').then(({ wind }) => {
        if (ended) return;
        effect = wind(scene, home);
        sync();
      }, () => { /* The painted cover still works when offline. */ });
    }
  }
  const observer = new MutationObserver(sync);
  // Leave the first paint and the first input free of any animation work.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      observer.observe(root, { attributes: true, attributeFilter: ['data-motion', 'data-board-style'] });
      observer.observe(home, { attributes: true, attributeFilter: ['data-table'] });
      document.addEventListener('visibilitychange', sync);
      media.addEventListener('change', sync);
      sync();
    });
  });
  return () => {
    ended = true;
    painting.dispose();
    observer.disconnect();
    document.removeEventListener('visibilitychange', sync);
    media.removeEventListener('change', sync);
    cancelAnimationFrame(frame);
    effect?.dispose();
    home.setAttribute('data-still', '');
  };
}
