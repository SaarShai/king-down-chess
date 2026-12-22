import { SealRound, saveSeals } from '../seals';
import { showShot } from './shot';
import { lessonLine } from './reading';
import type { DraftTurn } from '../turn';
import { onDrama } from '../drama';
import { chainTally } from './tally';
import { mark } from '../insignia';
import { pulse, reducedMotion, sound } from '../fx';
import type { Game } from '../../../game';
import { parseSq } from '../../../rules/engine';
import './lesson.css';

interface Host {
  play(board: { game: Game; prompt: string; boss: { title: string; tier: string; portrait: string } }, replace: boolean): Promise<void>;
  solved(line: string): void;
  announce(line: string): void;
  home(): void;
  bot(): void;
  next(): void;
}

function action(title: string, onPress: () => void, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'table-primary' : 'table-secondary';
  button.textContent = title;
  button.addEventListener('click', onPress);
  return button;
}

/** At mate, the Bishop guards the Beast. The game draws the last link, from Beast to King. */
function guardLine(screen: HTMLElement) {
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const ray = document.createElement('span');
  ray.className = 'first-guard';
  ray.setAttribute('aria-hidden', 'true');
  const foot = (square: string) => {
    const r = board.querySelector<HTMLElement>(`.play-square[data-square="${parseSq(square)}"]`)!.getBoundingClientRect();
    return { x: r.left + r.width * .5, y: r.top + r.height * .68 };
  };
  function align() {
    const box = board.getBoundingClientRect(), a = foot('a1'), b = foot('g7');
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
  return () => { resize.disconnect(); ray.remove(); };
}

function showChain(screen: HTMLElement) {
  const tally = chainTally();
  const track = document.createElement('div');
  track.className = 'first-chain';
  track.setAttribute('role', 'status');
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
      image.src = '/ui/pieces/' + victim.piece + (victim.side ? '-b' : '-w') + '.webp';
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
  const stop = [
    onDrama('moveStaged', move => { tally.stage(move); set(); }),
    onDrama('undo', () => { tally.undo(); set(); }),
    onDrama('moveCommitted', move => { if (move.mate && move.piece === 'beast' && move.captured.length === 3) clearRay = guardLine(screen); }),
  ];
  return () => { stop.forEach(dispose => dispose()); track.remove(); clearRay?.(); };
}

export function lesson(index: number, host: Host) {
  const round = new SealRound(index);
  let screen: HTMLElement | null = null, clear: (() => void) | undefined, closed = false;
  const mount = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    clear?.();
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.dataset.lesson = index ? 'chain' : 'shot';
    const back = action('Home', host.home);
    back.className = 'first-home';
    back.prepend(mark('back'));
    screen.querySelector('.play-opp')?.prepend(back);
    clear = index ? showChain(screen) : showShot(screen, round);
  });
  async function open(miss = '') {
    const prompt = miss || round.instruction;
    await host.play({ game: round.game, prompt,
      boss: { title: round.seal.goal, tier: 'Practice', portrait: '/ui/pieces/' + (index ? 'beast' : 'archer') + '-w.webp' } }, !!miss);
    if (!closed) host.announce(prompt);
  }
  void open();
  return {
    moved() {}, ended() {},
    lessonLine: (turn: DraftTurn, square: number | null) => lessonLine(round, turn, square),
    turnDone(game: Game) {
      if (closed || game !== round.game || round.solved) return false;
      const played = game.history.at(-1)!;
      if (played.lan !== round.seal.turns[0]) {
        game.undo();
        sound('no'); pulse('refuse');
        void open(round.miss(played.move));
        return true;
      }
      round.solved = true;
      saveSeals(index + 1);
      const title = screen?.querySelector('.play-opponent-name');
      if (title) title.textContent = round.goal;
      const buttons = document.createElement('div');
      buttons.className = 'first-actions';
      const next = action('Next puzzle', host.next, true);
      next.append(mark('next'));
      buttons.append(action('Play Bot', host.bot), next);
      screen?.append(buttons);
      host.solved(round.seal.reward);
      if (!screen?.dataset.finale) next.focus({ preventScroll: true });
      host.announce(round.seal.reward);
      return true;
    },
    leave() { closed = true; mount(); clear?.(); },
  };
}
