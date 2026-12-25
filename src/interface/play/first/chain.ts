import { pieceArt } from '../piece-art';
import { stillRect } from '../board-cursor';
import { onDrama } from '../drama';
import { reducedMotion } from '../fx';
import { chainTally } from './tally';
import { B, colorOf, typeOf } from '../../../rules/engine';
import { biteTrail, type ChainStart } from './trail';

/** At mate, the Bishop guards the Beast. The game draws the last link, from Beast to King. */
function guardLine(screen: HTMLElement, from: number, to: number) {
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const ray = document.createElement('span');
  ray.className = 'first-guard';
  ray.setAttribute('aria-hidden', 'true');
  const foot = (square: number) => {
    const r = stillRect(board.querySelector(`.play-square[data-square="${square}"]`)!);
    return { x: r.left + r.width * .5, y: r.top + r.height * .68 };
  };
  function align() {
    const box = stillRect(board), a = foot(from), b = foot(to);
    const dx = b.x - a.x, dy = b.y - a.y;
    ray.style.left = (a.x - box.left) + 'px';
    ray.style.top = (a.y - box.top) + 'px';
    ray.style.width = Math.hypot(dx, dy) + 'px';
    ray.style.rotate = Math.atan2(dy, dx) + 'rad';
  }
  align();
  board.append(ray);
  const resize = new ResizeObserver(align);
  resize.observe(board);
  // The squares move one frame after the board.
  resize.observe(board.querySelector(`.play-square[data-square="${to}"]`)!);
  return () => { resize.disconnect(); ray.remove(); };
}

export function showChain(screen: HTMLElement, round: ChainStart) {
  const bishop = round.turn.base.board.findIndex(code => typeOf(code) === B && colorOf(code) === 0);
  const trail = biteTrail(screen, round);
  const tally = chainTally();
  const track = document.createElement('div');
  track.className = 'first-chain';
  // One picture with one name. A live row would read its bare digits aloud over each capture.
  track.setAttribute('role', 'img');
  const sockets = [1, 2, 3].map(n => {
    const socket = document.createElement('span');
    socket.textContent = String(n);
    track.append(socket);
    return socket;
  });
  const set = () => {
    track.setAttribute('aria-label', tally.captures.length + ' of 3 captured');
    sockets.forEach((socket, i) => {
      const victim = tally.captures[i];
      if (!victim) {
        if (socket.firstElementChild) socket.textContent = String(i + 1);
        return;
      }
      if (socket.firstElementChild) return;
      const image = document.createElement('img');
      image.src = pieceArt(victim.piece + (victim.side ? '-b' : '-w'));
      image.alt = victim.piece;
      socket.replaceChildren(image);
      if (!reducedMotion()) socket.animate([
        { transform: 'scale(.72)', opacity: .55 }, { transform: 'scale(1.2)', offset: .5 }, { transform: 'none' },
      ], { duration: 270, easing: 'ease-out' });
    });
  };
  screen.append(track);
  set();
  let clearRay: (() => void) | undefined;
  let pending: number | undefined, timeout: number | undefined;
  function land() {
    if (pending == null) return;
    clearTimeout(timeout); pending = undefined;
    set(); trail.show(tally.captures.length);
  }
  const stop = [
    onDrama('moveStaged', move => {
      land(); tally.stage(move);
      if (move.piece !== 'beast' || !move.captured.length) { trail.show(0, false); return; }
      pending = move.captured[0].square;
      trail.strike(pending);
      if (reducedMotion() || screen.hasAttribute('data-symbols')) land();
      else timeout = window.setTimeout(land, 580); // skipped strikes can omit contact
    }),
    onDrama('contact', ({ captured }) => { if (captured.square === pending) land(); }),
    onDrama('undo', () => {
      clearTimeout(timeout); pending = undefined;
      tally.undo(); set(); trail.show(tally.captures.length);
    }),
    onDrama('moveCommitted', move => {
      land(); trail.show(0, false);
      if (bishop >= 0 && move.mate && move.piece === 'beast' && move.captured.length === 3) clearRay = guardLine(screen, bishop, move.to);
    }),
  ];
  return () => { clearTimeout(timeout); stop.forEach(dispose => dispose()); track.remove(); trail.dispose(); clearRay?.(); };
}
