import type { DramaEvents } from '../drama';
import { kingLabel } from '../texts';
import { meeting, muster } from './arrival';
import './opening.css';

function part(parent: HTMLElement, name: string, label = '') {
  const node = document.createElement('span');
  node.className = 'rival-' + name;
  node.textContent = label;
  parent.append(node);
  return node;
}

function paint(parent: HTMLElement, path: string) {
  const art = new Image();
  art.alt = ''; art.draggable = false;
  art.src = path;
  parent.append(art);
  return art;
}

/** Only the Play gate marks its cover as parting. No second curtain on Continue, New Game or Rematch. */
export function challenge(table: HTMLElement, cover: HTMLElement, match: DramaEvents['matchStart'], controller: AbortController) {
  const { signal } = controller;
  if (signal.aborted || !cover.isConnected || cover.hasAttribute('data-skip-gate') || document.hidden || table.querySelector('.play-versus')) return;
  const rate = document.documentElement.dataset.motion === 'fast' ? .5 : 1;
  const close = () => controller.abort();
  const options = { capture: true, signal };
  for (const event of ['pointerdown', 'keydown', 'resize']) window.addEventListener(event, close, options);
  table.addEventListener('click', close, options);
  document.addEventListener('visibilitychange', close, options);
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', close, options);

  const stage = document.createElement('div');
  stage.className = 'rival-opening';
  stage.setAttribute('aria-hidden', 'true');
  const veil = part(stage, 'dusk'), sky = part(stage, 'pass');
  const art = [paint(sky, '/ui/rival/pass.webp')];
  const sides = match.kings.map((king, i) => {
    const side = part(stage, i ? 'east' : 'west');
    art.push(paint(side, '/ui/crown/' + king.toLowerCase() + (i ? '-b.webp' : '-w.webp')));
    const name = part(side, 'legend', kingLabel(king, i === 0 ? 0 : 1));
    const light = i && king === 'Shadow' ? part(side, 'sight') : undefined;
    const square = table.querySelector('.opening-crown[data-side="' + i + '"]')?.closest('.play-square');
    return { side, name, light, square };
  });
  const sun = part(stage, 'dawn'), versus = part(stage, 'versus', 'VS');
  const keys = [...table.querySelectorAll<HTMLElement>('.piece-finder:not([inert]) button[data-piece]')];
  const army = keys.map((key, i) => {
    const piece = part(stage, 'champion');
    const { width, x, delay } = muster(i, keys.length);
    piece.style.width = width + '%'; piece.style.left = x + '%';
    const source = key.querySelector('img')!;
    const portraits = (key.dataset.squares?.split(' ') ?? []).map(sq => {
      const target = table.querySelector('.play-square[data-square="' + sq + '"]')!;
      return { target, image: paint(piece, source.src) };
    });
    const caption = part(piece, 'caption', key.textContent ?? '');
    return { piece, portraits, caption, delay };
  });
  const ready = Promise.all(art.map(image => image.decode())).then(() => true, () => false);
  const observer = new MutationObserver(reveal);
  let seated: number | undefined;
  let expiry = window.setTimeout(close, 10000);
  signal.addEventListener('abort', () => {
    clearTimeout(expiry);
    clearTimeout(seated);
    observer.disconnect();
    stage.remove();
    table.removeAttribute('data-meeting');
  }, { once: true });
  observer.observe(cover, { attributeFilter: ['data-parting', 'data-skip-gate'] });
  reveal();

  function reveal() {
    if (cover.hasAttribute('data-skip-gate') || !cover.isConnected) { close(); return; }
    if (!cover.hasAttribute('data-parting')) return;
    observer.disconnect();
    clearTimeout(expiry);
    // Never present a late painting over a match that's already under way.
    expiry = window.setTimeout(close, 380 * rate);
    void ready.then(decoded => {
      if (signal.aborted || !decoded || !table.isConnected || !cover.isConnected) { close(); return; }
      play();
    }).catch(close);
  }

  function play() {
    const board = table.querySelector('.play-board')!.getBoundingClientRect();
    const parent = table.getBoundingClientRect();
    const rank = (square: number) => {
      const sq = match.you ? 63 - square : square;
      return table.querySelector('.play-square[data-square="' + sq + '"]')!.getBoundingClientRect();
    };
    const { y, height } = meeting(rank(51).bottom, rank(11).top, board.width);
    if (height < 70) { close(); return; }
    Object.assign(stage.style, {
      left: board.left - parent.left + 'px', top: y - parent.top + 'px', width: board.width + 'px', height: height + 'px',
    });
    table.setAttribute('data-meeting', '');
    table.append(stage);
    clearTimeout(expiry);
    const duel = army.length ? 980 : 1350;
    seated = window.setTimeout(() => table.removeAttribute('data-meeting'), (duel + 160) * rate);
    expiry = window.setTimeout(close, 1930 * rate);
    function land(node: HTMLElement, target: Element) {
      const from = node.getBoundingClientRect(), to = target.getBoundingClientRect();
      const x = to.left - from.left + (to.width - from.width) / 2;
      const y = to.top - from.top + (to.height - from.height) / 2;
      const scale = .9 * Math.min(to.width / from.width, to.height / from.height);
      return 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    }
    function run(node: HTMLElement, start: number, duration: number, frames: Keyframe[]) {
      node.animate(frames, { delay: start * rate, duration: duration * rate, fill: 'both' });
    }
    run(veil, 160, 1560, [{ opacity: 0 }, { opacity: 1, offset: .17 }, { opacity: 1, offset: .85 }, { opacity: 0 }]);
    run(sky, 165, 1590, [
      { opacity: 0, transform: 'scale(.86,.35)' },
      { opacity: 1, transform: 'none', offset: .15 },
      { opacity: 1, transform: 'scale(1.04)', offset: .84 },
      { opacity: 0, transform: 'scale(1.1,.35)' },
    ]);
    sides.forEach(({ side, name, light, square }, i) => {
      const sign = i ? 1 : -1;
      const end = square ? land(side, square) : 'translateX(' + sign * 65 + '%) scale(.73)';
      if (light) run(light, 360, 480, [
        { opacity: 0, transform: 'scaleX(.14)' }, { opacity: 1, transform: 'scaleX(1.12)', offset: .23 },
        { opacity: .8, transform: 'scaleX(.72)', offset: .55 }, { opacity: 0 },
      ]);
      run(name, duel - 130, 135, [{ opacity: 1 }, { opacity: 0 }]);
      run(side, 215, duel, [
        { opacity: 0, transform: 'translateX(' + sign * 80 + '%) scale(1.25)', easing: 'ease-out' },
        { opacity: 1, transform: 'translateX(' + -sign * 4 + '%)', offset: .24 },
        { opacity: 1, transform: 'scale(1.04)', offset: .69, easing: 'cubic-bezier(.33,.05,.32,1)' },
        { opacity: .85, transform: end, offset: .94 }, { opacity: 0, transform: end },
      ]);
    });
    run(sun, 390, 675, [
      { transform: 'scale(.14)', opacity: 0 }, { transform: 'scale(1.5)', opacity: 1, offset: .16 },
      { transform: 'scale(.72)', opacity: .36, offset: .48 }, { transform: 'none', opacity: 0 },
    ]);
    run(versus, 400, 630, [
      { opacity: 0, transform: 'scale(2.6)' }, { opacity: 1, transform: 'scale(.87)', offset: .2 },
      { opacity: 1, transform: 'none', offset: .7 }, { opacity: 0, transform: 'scale(.6)' },
    ]);
    for (const { piece, portraits, caption, delay } of army) {
      // Copies of a piece share the introduction, then separate to show the actual back rank.
      for (const { image, target } of portraits) {
        const end = land(image, target);
        run(image, 1570 + delay / 3, 310, [
          { opacity: 1, transform: 'none', easing: 'cubic-bezier(.35,.08,.37,1)' },
          { opacity: 1, transform: end, offset: .8 }, { opacity: 0, transform: end },
        ]);
      }
      run(caption, 1530, 100, [{ opacity: 1 }, { opacity: 0 }]);
      run(piece, 1000 + delay, 320 - delay / 2, [
        { opacity: 0, transform: 'translateY(30%) scale(.42)', easing: 'ease-out' },
        { opacity: 1, transform: 'translateY(-3%) scale(1.08)', offset: .58 },
        { opacity: 1, transform: 'none' },
      ]);
    }
  }
}
