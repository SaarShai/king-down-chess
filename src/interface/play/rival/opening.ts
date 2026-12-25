import type { DramaEvents } from '../drama';
import { kingLabel } from '../texts';
import { landing, meeting, muster } from './arrival';
import './opening.css';

function part(parent: HTMLElement, name: string, label = '') {
  const node = document.createElement('span');
  node.className = 'rival-' + name;
  node.textContent = label;
  parent.append(node);
  return node;
}

/** `of`: the same picture on the table. It is asked for in the same mode, and its small copy stands in for a late one. */
function paint(parent: HTMLElement, path: string, of?: HTMLImageElement) {
  const art = new Image();
  art.alt = ''; art.draggable = false;
  if (of) {
    art.crossOrigin = 'anonymous';
    art.style.backgroundImage = of.style.backgroundImage;
    art.addEventListener('load', () => { art.style.backgroundImage = ''; }, { once: true });
  }
  art.src = path;
  parent.append(art);
  return art;
}

function place(node: HTMLElement, left: number, top: number, width: number, height: number) {
  Object.assign(node.style, { left: left + '%', top: top + '%', width: width + '%', height: height + '%' });
  return { left, top, width, height };
}

/** Play parts the title. Leaving the opening lesson can instead reuse a board that's already visible. */
export async function challenge(table: HTMLElement, match: DramaEvents['matchStart'],
  controller: AbortController, playable: Promise<number>) {
  const { signal } = controller;
  const close = () => controller.abort();
  if (!table.isConnected || signal.aborted || document.hidden || table.querySelector('.play-versus')) return close();
  const rate = document.documentElement.dataset.motion === 'fast' ? .5 : 1;
  const actions: Animation[] = [];

  const stage = document.createElement('div');
  stage.className = 'rival-opening';
  stage.setAttribute('aria-hidden', 'true');
  const veil = part(stage, 'dusk'), sky = part(stage, 'pass');
  const art = [paint(sky, '/ui/rival/pass.webp')];
  const sides = match.kings.map((king, i) => {
    const side = part(stage, i ? 'east' : 'west');
    const slot = place(side, i ? 56 : 11, 0, 33, 100);
    art.push(paint(side, '/ui/crown/' + king.toLowerCase() + (i ? '-b.webp' : '-w.webp')));
    const name = part(side, 'legend', kingLabel(king, i === 0 ? 0 : 1));
    const light = i && king === 'Shadow' ? part(side, 'sight') : undefined;
    const square = table.querySelector('.opening-crown[data-side="' + i + '"]')?.closest('.play-square');
    return { side, slot, name, light, square };
  });
  const sun = part(stage, 'dawn'), versus = part(stage, 'versus', 'VS');
  const keys = [...table.querySelectorAll<HTMLElement>('.piece-finder:not([inert]) button[data-piece]')];
  stage.toggleAttribute('data-small-army', keys.length <= 4);
  const army = keys.map((key, i) => {
    const piece = part(stage, 'champion');
    const { width, x, delay } = muster(i, keys.length);
    const slot = place(piece, x - width / 2, 11, width, 78);
    const figure = { ...slot, height: slot.height * .77 };
    const source = key.querySelector('img')!;
    const portraits = (key.dataset.origins?.split(' ') ?? []).map(sq => {
      const target = table.querySelector('.play-square[data-square="' + sq + '"]')!;
      const image = paint(piece, source.src, source);
      image.style.height = '77%';
      if (!image.style.backgroundImage) art.push(image);
      return { target, image };
    });
    const caption = part(piece, 'caption', key.textContent ?? '');
    return { piece, figure, portraits, caption, delay };
  });
  const [start] = await Promise.all([playable, ...art.map(image => image.decode())]);
  if (signal.aborted || !table.isConnected || !table.hasAttribute('data-first-look') || table.dataset.fault) return close();
  const elapsed = performance.now() - start;
  if (elapsed > 360 * rate) return close();
  let seated: number | undefined;
  const expiry = window.setTimeout(close, 1930 * rate - elapsed);
  signal.addEventListener('abort', () => {
    clearTimeout(expiry);
    clearTimeout(seated);
    for (const animation of actions) animation.cancel();
    stage.remove();
    table.removeAttribute('data-meeting');
  }, { once: true });
  play(elapsed);

  function play(elapsed: number) {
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
    const ranks = { left: board.left, top: y, width: board.width, height };
    function land(slot: ReturnType<typeof place>, target: Element) {
      const { x, y, scale } = landing(ranks, slot, target.getBoundingClientRect());
      return 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    }
    const ends = sides.map(({ slot, square }) => square && land(slot, square));
    const paths = army.map(({ figure, portraits }) => portraits.map(({ target }) => land(figure, target)));
    table.setAttribute('data-meeting', '');
    table.append(stage);
    const duel = army.length ? 940 : 1350;
    seated = window.setTimeout(() => table.removeAttribute('data-meeting'), (duel + 160) * rate - elapsed);
    function run(node: HTMLElement, start: number, duration: number, frames: Keyframe[]) {
      actions.push(node.animate(frames, { delay: start * rate - elapsed, duration: duration * rate, fill: 'both' }));
    }
    run(veil, 160, 1560, [{ opacity: 0 }, { opacity: 1, offset: .17 }, { opacity: 1, offset: .85 }, { opacity: 0 }]);
    run(sky, 165, 1590, [
      { opacity: 0, transform: 'scale(.86,.35)' },
      { opacity: 1, transform: 'none', offset: .15 },
      { opacity: 1, transform: 'scale(1.04)', offset: .84 },
      { opacity: 0, transform: 'scale(1.1,.35)' },
    ]);
    sides.forEach(({ side, name, light }, i) => {
      const sign = i ? 1 : -1;
      const end = ends[i] ?? 'translateX(' + sign * 65 + '%) scale(.73)';
      if (light) run(light, 360, 480, [
        { opacity: 0, transform: 'scaleX(.14)' }, { opacity: 1, transform: 'scaleX(1.12)', offset: .23 },
        { opacity: .8, transform: 'scaleX(.72)', offset: .55 }, { opacity: 0 },
      ]);
      run(name, 335, duel - 310, [
        { opacity: 0 }, { opacity: 1, offset: .17 }, { opacity: 1, offset: .83 }, { opacity: 0 },
      ]);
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
    for (const [i, { piece, portraits, caption, delay }] of army.entries()) {
      // Copies of a piece share the introduction, then separate to show the actual back rank.
      for (const [j, { image }] of portraits.entries()) {
        const end = paths[i][j];
        run(image, 1570 + delay / 3, 310, [
          { opacity: 1, transform: 'none', easing: 'cubic-bezier(.35,.08,.37,1)' },
          { opacity: 1, transform: end, offset: .8 }, { opacity: 0, transform: end },
        ]);
      }
      run(caption, 1550, 100, [{ opacity: 1 }, { opacity: 0 }]);
      run(piece, 965 + delay, 290 - delay / 2, [
        { opacity: 0, transform: 'translateY(30%) scale(.42)', easing: 'ease-out' },
        { opacity: 1, transform: 'translateY(-3%) scale(1.08)', offset: .58 },
        { opacity: 1, transform: 'none' },
      ]);
    }
  }
}
