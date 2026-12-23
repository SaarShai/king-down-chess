import type { storedTrail } from '../learn/trail';
import type { Art } from './home';
import { A, K, S, colorOf, parseSq, sqName, typeOf } from '../../rules/engine';
import { SealRound, saveSeals, SEAL_COUNT, sealsEarned } from './seals';
import { stoneTile } from './stone-tiles';
import { text } from './texts';
import { watchPieceHold } from './piece-hold';
import { mark } from './insignia';
import { pulse, reducedMotion, sound } from './fx';
import { cellCorners } from './turn-guides';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}

/** A move on the cover uses the same draft and commitment as a match. No match save is touched. */
export function sealTable(art: Art, onLearn: () => void, onPlay?: (source: HTMLButtonElement) => void, replay?: 0 | 2, advance?: () => void, beast = false) {
  const initial = sealsEarned(), inBook = !onPlay;
  const first = replay ?? (beast && initial === 1 ? 2 : initial % SEAL_COUNT);
  let round = new SealRound(first), paused = !inBook && initial > 0;
  let practising = inBook || initial > 0;
  let onExit: (() => void) | undefined;
  let earned = initial;
  let trail: ReturnType<typeof storedTrail>;
  let readTrail: typeof storedTrail | undefined;
  const root = node('section', 'seal-table'), title = node('h2', 'seal-title');
  const track = node('div', 'seal-seals'), header = node('div', 'seal-heading');
  const board = node('div', 'seal-board'), copy = node('p', 'seal-instruction'), controls = node('div', 'seal-commit');
  const undo = node('button', 'table-secondary seal-undo', 'Undo'), end = node('button', 'table-primary seal-end', 'End turn');
  const next = node('button', 'table-primary seal-next'), home = node('button', 'table-secondary seal-home');
  const book = node('button', 'table-secondary seal-book', 'Guide');
  watchPieceHold(board, target => {
    const cell = target.closest<HTMLButtonElement>('.seal-square');
    if (!cell?.dataset.sq || cell.disabled || !art.openPuzzleGuide) return;
    const code = round.turn.position.board[parseSq(cell.dataset.sq)];
    if (!code) return;
    return () => art.openPuzzleGuide?.(typeOf(code), cell);
  });
  book.prepend(mark('guide'));
  book.setAttribute('aria-haspopup', 'dialog');
  book.addEventListener('click', () => art.openPuzzleGuide?.(round.index ? S : A, book));
  const pause = node('button', 'kd-button seal-pause', 'Home');
  pause.type = 'button';
  pause.prepend(mark('back'));
  pause.addEventListener('click', park);
  const medals = node('div', 'seal-medals'), resume = node('button', 'table-secondary seal-resume');
  const choices = node('div', 'seal-options'), learn = node('button', 'table-secondary seal-continue', 'Keep learning');
  learn.type = 'button'; learn.append(mark('next'));
  learn.addEventListener('click', onLearn);
  choices.append(learn, resume);
  const readout = node('div', 'seal-report');
  root.setAttribute('aria-label', 'Opening puzzles');
  board.setAttribute('role', 'group');
  readout.setAttribute('role', 'status');
  readout.setAttribute('aria-atomic', 'true');
  copy.id = inBook ? 'practice-directions' : 'seal-directions';
  board.setAttribute('aria-describedby', copy.id);
  undo.prepend(mark('undo')); end.prepend(mark('crown'));
  for (const b of [book, undo, end, next, home, resume]) b.type = 'button';
  function park() {
    if (inBook) { onLearn(); return; }
    if (onExit) { onExit(); onExit = undefined; return; }
    paused = true;
    render();
    (learn.hidden ? resume : learn).focus({ preventScroll: true });
  }
  home.addEventListener('click', () => round.solved && onPlay ? onPlay(home) : park());
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && practising && !paused) { event.stopPropagation(); event.preventDefault(); park(); }
  });
  resume.addEventListener('click', () => {
    practising = true;
    paused = false;
    if (round.index === 0 && round.solved && trail?.beast) change(2);
    else if (round.solved) change((round.index + 1) % SEAL_COUNT);
    else { render(); focusCursor(); }
  });
  undo.addEventListener('click', () => {
    round.undo(); sound('rewind'); render();
    if (undo.hidden) focusCursor();
  });
  end.addEventListener('click', () => {
    const result = round.finish();
    if (result === 'blocked') return;
    if (result === 'solved') {
      earned = Math.max(earned, round.index + 1);
      saveSeals(earned);
      if (readTrail) trail = readTrail(earned);
      pulse('success'); sound('victory');
    }
    else if (result === 'miss') { pulse('refuse'); sound('no'); }
    else sound('pass');
    render();
    if (round.solved) (next.dataset.lead === 'play' ? home : next).focus({ preventScroll: true });
    else focusCursor();
    if (!reducedMotion() && round.solved) {
      track.children[round.index]?.animate([
        { scale: '1.8', opacity: .35 }, { scale: '.85', offset: .58 }, { scale: '1' },
      ], { duration: 360, easing: 'ease-out' });
    }
  });
  next.addEventListener('click', () => {
    if (round.index === 2) (advance ?? onLearn)();
    else if (!round.index && (beast || trail?.beast) && initial < 2) change(2);
    else change(round.index + 1);
  });
  function change(index: number) {
    round = new SealRound(index);
    build(); render(); focusCursor();
    if (!reducedMotion()) board.animate([{ opacity: .45, transform: 'translateY(6px) scale(.96)' }, { opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.18,.76,.16,1)' });
  }
  const squares = new Map<number, HTMLButtonElement>();
  const focusCursor = () => squares.get(round.cursor)?.focus({ preventScroll: true });
  function focusSquare(sq: number) {
    for (const [n, b] of squares) b.tabIndex = n === sq ? 0 : -1;
  }
  function build() {
    root.dataset.seal = String(round.index + 1);
    const width = round.index ? 8 : 5, order = round.squares;
    squares.clear();
    board.replaceChildren();
    board.style.setProperty('--files', String(width));
    for (const [i, sq] of order.entries()) {
      const cell = node('button', 'seal-square');
      cell.type = 'button';
      cell.dataset.sq = sqName(sq);
      stoneTile(cell, sq);
      cell.addEventListener('focus', () => focusSquare(sq));
      cell.addEventListener('keydown', event => {
        const x = i % width;
        const dir: Record<string, number> = { ArrowRight: x === width - 1 ? 0 : 1, ArrowLeft: x ? -1 : 0, ArrowUp: -width, ArrowDown: width };
        if (Object.hasOwn(dir, event.key)) {
          event.preventDefault(); squares.get(order[i + dir[event.key]])?.focus();
        }
      });
      cell.addEventListener('click', () => {
        const prev = round.turn.captures.at(-1) ?? round.selected;
        practising = true;
        const result = round.tap(sq);
        focusSquare(sq);
        if (result === 'refuse') { sound('no'); pulse('refuse'); }
        else { sound(result === 'shot' ? 'shotHit' : result === 'chain' ? 'chain' : 'tick'); pulse('tick'); }
        render();
        if (reducedMotion()) return;
        if (result === 'refuse') cell.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(-2px)' }, { transform: 'none' }], 150);
        if (prev < 0 || !['chain', 'shot', 'step'].includes(result)) return;
        const source = squares.get(prev)!.getBoundingClientRect(), dest = cell.getBoundingClientRect();
        const dx = dest.x - source.x, dy = dest.y - source.y;
        if (result === 'shot') {
          // Put the arrow on the board plane so perspective never displaces the point of impact.
          const arrow = node('span', 'seal-flight'), start = squares.get(prev)!;
          const x = start.offsetLeft - cell.offsetLeft, y = start.offsetTop - cell.offsetTop;
          const len = Math.hypot(x, y);
          arrow.style.rotate = Math.atan2(-y, -x) + 'rad';
          arrow.style.width = Math.min(34, len * .4) + 'px';
          cell.append(arrow);
          const flight = arrow.animate([
            { transform: `translateX(${-len}px)`, opacity: 0 },
            { transform: `translateX(${-len * .91}px)`, opacity: 1, offset: .14 },
            { transform: 'translateX(0)', opacity: 1, offset: .77 },
            { transform: 'translateX(1px)', opacity: 0 },
          ], 225);
          flight.onfinish = () => arrow.remove();
          cell.querySelector('.seal-ghost')?.animate([
            { opacity: 1 }, { opacity: .42, transform: 'scale(.91)' },
          ], { delay: 143, duration: 138, fill: 'backwards' });
          const halo = node('span', 'seal-impact'); cell.append(halo);
          const flash = halo.animate([{ transform: 'scale(.1)', opacity: 0 }, { opacity: 1, offset: .17 }, { transform: 'scale(1.2)', opacity: 0 }],
            { delay: 155, duration: 300, easing: 'ease-out', fill: 'backwards' });
          flash.onfinish = () => halo.remove();
        } else {
          cell.querySelector('img')?.animate([{ transform: `translate(${-dx}px, ${-dy}px)` }, { transform: 'none' }], { duration: 195, easing: 'cubic-bezier(.2,.85,.25,1)' });
        }
      });
      squares.set(sq, cell); board.append(cell);
    }
    focusSquare(round.cursor);
  }
  // The same position remains on the cover. Medals only replace it after the third win.
  function showReturn() {
    const finished = earned === SEAL_COUNT;
    if (finished && !medals.childElementCount) {
      medals.setAttribute('aria-hidden', 'true');
      for (const [i, type] of [A, S, S].entries()) {
        const coin = node('span', 'seal-coin');
        const figure = art.figure(type, i === 2 ? 1 : 0, round.game.rules);
        figure.draggable = false;
        coin.append(figure);
        medals.append(coin);
      }
    }
    learn.hidden = !finished;
    resume.hidden = finished;
    if (finished) {
      title.textContent = trail?.done ? `All ${trail.total} solved!` : trail ? `${trail.tag} solved` : '3 puzzles solved';
      learn.replaceChildren(trail?.done ? 'Review puzzles' : 'Next puzzle', mark('next'));
    } else {
      title.textContent = round.goal;
      resume.replaceChildren(mark('play'), round.solved ? 'Next puzzle' : 'Resume puzzle');
    }
    copy.textContent = '';
  }
  function render() {
    const { turn, solved, index } = round;
    const pending = !!turn.length && !solved, selected = turn.captures.at(-1) ?? round.selected;
    const targets = round.targets, position = turn.position;
    const finished = paused && earned === SEAL_COUNT;
    board.hidden = track.hidden = finished;
    board.inert = paused;
    root.toggleAttribute('data-resume', paused && !finished);
    root.dataset.earned = String(earned);
    root.toggleAttribute('data-practice', practising && !paused);
    pause.hidden = !practising || paused || inBook;
    medals.hidden = !finished; choices.hidden = !paused;
    if (finished) {
      root.dataset.phase = 'parked';
      controls.hidden = true;
      showReturn();
      return;
    }
    root.dataset.phase = solved ? 'solved' : pending ? 'pending' : selected >= 0 ? 'selected' : 'idle';
    title.textContent = round.goal;
    copy.textContent = round.instruction;
    // The longest replies take a smaller size, so the report keeps two lines and the board keeps its place.
    copy.toggleAttribute('data-long', round.instruction.length > 44);
    track.replaceChildren();
    track.setAttribute('aria-label', `Puzzle ${index + 1} of 3`);
    track.setAttribute('role', 'img');
    for (let i = 0; i < SEAL_COUNT; i++) {
      const gem = node('span', i < index || i === index && solved ? 'earned' : i === index ? 'current' : '');
      if (gem.className === 'earned') gem.append(mark('tick'));
      track.append(gem);
    }
    board.setAttribute('aria-label', (index ? 'Chessboard. ' : 'Archer practice. ') + round.goal);
    for (const [sq, cell] of squares) {
      const code = position.board[sq], sqLabel = sqName(sq), legal = targets.includes(sq);
      const goal = !index ? sqLabel === 'd7' || legal : index === 2 && typeOf(code) === K && !colorOf(code);
      if (code && (sq === round.cursor || goal || cell.matches(':focus-visible'))) {
        const label = round.game.context.nameOf(typeOf(code));
        cell.dataset.name = label[0].toUpperCase() + label.slice(1);
      }
      else delete cell.dataset.name;
      const ghost = pending && !index && turn.steps[0]?.move.captures.includes(sq) ? turn.base.board[sq] : 0;
      if (!ghost) { cell.querySelector('.seal-ghost')?.remove(); delete cell.dataset.shot; }
      const desc = ghost ? 'target, ' + round.game.context.nameOf(typeOf(ghost)) : code ? (colorOf(code) ? 'Black ' : 'White ') + round.game.context.nameOf(typeOf(code)) : 'empty';
      cell.setAttribute('aria-label', `${sqLabel}, ${desc}${legal ? code ? ', capture' : ', move' : ''}`);
      cell.setAttribute('aria-pressed', String(selected === sq));
      cell.disabled = solved;
      cell.toggleAttribute('data-target', legal && !!code);
      cell.toggleAttribute('data-step', legal && !code);
      cell.toggleAttribute('data-land', pending && sq === (turn.captures.at(-1) ?? turn.steps[0]?.move.captures[0] ?? turn.steps[0]?.move.to));
      // A match draws the same corners: gold on the selected piece and on a staged landing, red on a capture.
      const cue = legal && code ? 'capture' : selected === sq ? 'actor' : cell.hasAttribute('data-land') ? 'staged' : '';
      if ((cell.dataset.cue ?? '') !== cue) {
        cell.querySelector('.turn-guides')?.remove();
        if (cue) { cell.dataset.cue = cue; cell.prepend(cellCorners(cue)); }
        else delete cell.dataset.cue;
      }
      if (cell.dataset.code === String(code)) continue;
      if (code) cell.dataset.side = colorOf(code) ? 'black' : 'white';
      else delete cell.dataset.side;
      cell.dataset.code = String(code);
      cell.replaceChildren(...cell.querySelectorAll('.turn-guides'));
      if (ghost) {
        const target = art.figure(typeOf(ghost), colorOf(ghost), round.game.rules);
        target.className = 'seal-figure seal-ghost';
        target.setAttribute('aria-hidden', 'true');
        cell.dataset.shot = 'true';
        cell.append(target);
      }
      if (code) {
        const piece = art.figure(typeOf(code), colorOf(code), round.game.rules);
        piece.draggable = false;
        piece.className = 'seal-figure';
        cell.append(piece);
      }
    }
    controls.hidden = !practising || paused;
    if (paused) {
      root.dataset.phase = 'parked';
      showReturn();
      return;
    }
    undo.hidden = !pending;
    book.hidden = solved || !art.openPuzzleGuide;
    end.hidden = solved;
    end.disabled = !turn.canFinish;
    end.className = (pending && round.moreToCapture ? 'table-secondary' : 'table-primary') + ' seal-end';
    next.hidden = !solved;
    const lead = !inBook && index === 2;
    next.dataset.lead = lead ? 'play' : 'puzzle';
    home.replaceChildren(mark('bot'), text.playBot);
    home.className = (lead ? 'table-primary' : 'table-secondary') + ' seal-home';
    next.className = (lead ? 'table-secondary' : 'table-primary') + ' seal-next';
    home.hidden = inBook || !solved;
    next.textContent = lead && trail?.done ? 'Review puzzles' : 'Next puzzle';
    next.append(mark('next'));
    if (!pending && selected === -1) focusSquare(round.cursor);
  }
  controls.append(home, book, undo, end, next);
  header.append(title, track); readout.append(header, copy);
  root.append(board, medals, readout, controls, choices);
  build(); render();
  return { element: root, pause,
    open(exit: () => void) {
      const alreadyOpen = !!onExit;
      onExit = exit;
      if (alreadyOpen) return;
      practising = true; paused = false;
      render();
      if (round.solved) next.focus({ preventScroll: true });
      else focusCursor();
    },
    setTrail(read: typeof storedTrail) {
      readTrail = read;
      trail = read(earned);
      if (trail?.beast && initial === 1 && round.index === 1 && paused && !round.solved && round.selected < 0 && !round.turn.length) {
        round = new SealRound(2);
        build(); render();
      } else if (paused) showReturn();
      else if (round.solved && round.index === 2) render();
    },
  };
}

/** Practice stays available when the cover shows a saved game instead of a puzzle. */
export function practiceTable(art: Art, onBack: () => void, replay?: 0 | 2, advance?: () => void, beast = false) {
  const dialog = node('dialog', 'practice-window');
  const back = node('button', 'table-secondary', 'Map');
  back.type = 'button'; back.prepend(mark('back'));
  back.addEventListener('click', onBack);
  const head = node('div', 'practice-title');
  head.append(back, node('h2', '', 'Learn'));
  const table = sealTable(art, onBack, undefined, replay, advance, beast);
  dialog.setAttribute('aria-label', 'Opening puzzles');
  dialog.append(head, table.element);
  dialog.addEventListener('cancel', event => { event.preventDefault(); onBack(); });
  document.body.append(dialog);
  return { element: dialog, update() {}, focus() { dialog.showModal(); }, dispose() { dialog.close(); dialog.remove(); } };
}
