import type { Game } from '../../game';
import { hold } from '../daily-puzzles/spring';
import { NOT_THIS_MOVE } from '../play/wrong-move';
import { createTryPieceDraft, tryGame, type TryPieceDraft } from '../play/try-piece';
import { onDrama } from '../play/drama';
import { pulse, sound } from '../play/fx';
import { DraftTurn } from '../play/turn';
import { showChain } from '../play/first/chain';
import { guideFlight } from '../play/first/shot';
import { face, finishScreen } from './end';
import { actionLine, showActors } from './reading';
import { noteTry } from './route';
import type { TryPiece } from './scenes';
import '../play/first/practice.css';
import './finish.css';

interface Host {
  play(board: { game: Game; prompt: string; boss: { title: string; tier: string; portrait: string } }, replace: boolean): Promise<void>;
  solved(line: string): void;
  announce(line: string): void;
  home(): void;
  bot(): void;
}

/** Only End turn reaches this judge. A wrong move is never handed to a Bot. */
export function verdict(game: Game) {
  if (!game.history.length) return 'idle';
  return game.status === 'checkmate' && game.pos.turn === 1 ? 'mate' : 'retry';
}

export function mountFinish(initial: TryPieceDraft, host: Host) {
  const played = new Set<TryPiece>();
  let scene = initial, board = scene.game;
  let screen: HTMLElement | null = null;
  let clearMarks: (() => void) | undefined, clearPanel: (() => void) | undefined;
  let closed = false, won = false;
  function clear() {
    clearMarks?.(); clearMarks = undefined;
    clearPanel?.(); clearPanel = undefined;
  }
  const off = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    clear();
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.dataset.seal = 'finish';
    const { piece, square } = scene.spotlight;
    screen.dataset.pieceLink = piece;
    noteTry(piece);
    if (piece === 'beast') clearMarks = showChain(screen, { index: 1, cursor: square, turn: new DraftTurn(board) });
    else {
      const clearNames = showActors(screen, piece);
      const clearFlight = piece === 'archer' ? guideFlight(screen) : undefined;
      clearMarks = () => { clearNames(); clearFlight?.(); };
    }
  });
  async function open(piece?: TryPiece, miss = false) {
    if (closed) return;
    if (piece) scene = createTryPieceDraft(piece);
    won = false;
    board = piece ? scene.game : miss ? tryGame(scene) : initial.game;
    const { name, hint: prompt, piece: id } = scene.spotlight;
    const current = board;
    await host.play({ game: board, prompt, boss: { title: name, tier: '', portrait: face(id) } }, !!screen);
    if (closed || board !== current || won) return;
    if (miss && screen) hold({ screen });
    host.announce(miss ? NOT_THIS_MOVE : prompt);
  }
  return {
    open,
    get lead() { return scene.spotlight.square; },
    moved() {}, ended() {},
    exit: { label: 'Home', go: host.home },
    task() {
      const { hint, cheer } = scene.spotlight;
      return won ? { goal: 'King down', line: cheer } : { goal: 'Checkmate in 1', ask: hint };
    },
    sealLine(turn: DraftTurn, square: number | null): [string, string] | undefined {
      const spot = scene.spotlight;
      if (turn.length) {
        if (turn.chain) return [turn.captures.length + ' of 3 captured.', turn.captures.length < 3 ? 'Capture again.' : 'End turn or undo.'];
        const line = actionLine(turn);
        return line ? [line, 'End turn or undo.'] : undefined;
      }
      if (square !== spot.square) return;
      return [spot.hint, '']; // The goal stands on the paper.
    },
    turnDone(game: Game) {
      if (closed || board !== game) return false;
      if (won || !screen) return true;
      const result = verdict(game);
      if (result === 'retry') {
        sound('no'); pulse('refuse');
        void open(undefined, true);
      } else if (result === 'mate') {
        won = true;
        const { piece, cheer } = scene.spotlight;
        screen.querySelector('.first-chain')?.remove();
        host.solved(cheer);
        played.add(piece);
        clearPanel = finishScreen(screen, piece, played, host.bot, id => void open(id));
        host.announce('Checkmate. ' + cheer);
      }
      return true;
    },
    leave() {
      closed = true; off(); clear();
      if (screen) { delete screen.dataset.seal; delete screen.dataset.pieceLink; }
    },
  };
}
