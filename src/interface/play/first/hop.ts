import type { Game } from '../../../game';
import { RELEASED_CARDS } from '../../../content/cards';
import { CAMPAIGN } from '../../../puzzles/campaign';
import { judgeTurn, puzzleGame } from '../../../puzzles/play';
import { wrongReason } from '../../daily-puzzles/missed-mate';
import { hold } from '../../daily-puzzles/spring';
import { ownerWords } from '../../gauntlet/view-types';
import { onDrama } from '../drama';
import { cardPicture } from '../card-picture';
import { pulse, sound } from '../fx';
import { mark } from '../insignia';
import { pieceArt } from '../piece-art';
import { action } from './action';
import { hopOptions, showHops } from './hop-routes';
import './practice.css';
import './hop.css';

/** Borrow one existing card puzzle. Learn and the new match keep their own hands and records. */
export function oneHop() {
  const { puzzle, trap } = CAMPAIGN.find(s => s.puzzle.id === 'tc-c3-hop-one-hop')!;
  const game = puzzleGame(puzzle);
  return {
    game, puzzle,
    finish() {
      const verdict = judgeTurn(puzzle, game, trap);
      if (verdict.kind === 'solved') return '';
      const why = wrongReason(game, puzzle.goal, puzzle.turns ?? 1);
      game.undo();
      return verdict.kind === 'wrong' && verdict.trapWhy ? ownerWords(verdict.trapWhy) : why;
    },
  };
}

interface Host {
  hand: Game['rules']['hands'][0];
  play(board: { game: Game; prompt: string; boss: { title: string; tier: string; portrait: string } }, replace: boolean): Promise<void>;
  announce(line: string): void;
  solved(line: string): void;
  home(): void;
  bot(): void;
}

/** The offer already dealt the cards. Both players get this hand, even when it has no Hop. */
function deal(hand: Host['hand']) {
  const row = document.createElement('div');
  row.className = 'first-chain hop-hand';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Both players get these cards');
  for (const id of hand) {
    const card = RELEASED_CARDS.find(c => c.id === id)!;
    const slot = document.createElement('div'), img = document.createElement('img'), name = document.createElement('b');
    img.src = cardPicture(card.art); img.alt = '';
    name.textContent = card.name;
    slot.append(img, name);
    row.append(slot);
  }
  return row;
}

export function mountHop(host: Host) {
  const { game, puzzle, finish } = oneHop();
  const routes = hopOptions(game), hand = deal(host.hand);
  const boss = { title: puzzle.title, portrait: pieceArt('queen-w'), tier: 'Practice' };
  let screen: HTMLElement | null = null, closed = false, won = false;
  let detach: (() => void) | undefined;
  const playBot = () => { if (!closed) host.bot(); };
  const skip = action('Skip', playBot);
  skip.className = 'battle-skip'; // the place that the short battle gives it
  skip.append(mark('next'));
  skip.setAttribute('aria-label', 'Skip to Bot game');
  const off = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    detach?.();
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.dataset.seal = 'hop';
    screen.querySelector('.play-opp')!.prepend(skip);
    detach = showHops(screen, routes);
  });
  async function open(miss = '') {
    await host.play({ game, boss, prompt: puzzle.prompt }, true);
    if (closed || won || !screen) return;
    screen.querySelector<HTMLElement>('.play-own .play-card')?.focus({ preventScroll: true });
    if (miss) hold({ screen }, miss);
    host.announce(miss || puzzle.prompt);
  }
  return {
    fromResult: true,
    menuHome: true,
    sealCursor: routes[0].from,
    open, moved() {}, ended() {},
    task: () => won ? { goal: 'Checkmate', line: 'Your next hand' } : undefined,
    sealLine(turn: { length: number }, square: number | null): [string, string] | undefined {
      if (!turn.length && square == null) return ['Play Hop.', 'Your Queen jumps one piece.'];
    },
    turnDone(played: Game) {
      if (closed || played !== game) return false;
      if (won || !screen || !game.history.length) return true;
      const miss = finish();
      if (miss) {
        sound('no'); pulse('refuse');
        void open(miss);
        return true;
      }
      won = true;
      detach?.();
      const actions = document.createElement('div'), play = action('Play Bot', playBot, true);
      actions.className = 'first-actions';
      actions.append(action('Home', host.home), play);
      screen.append(hand, actions);
      // The crown consumes taps on the film. Keep the explicit skip above it and
      // let a tap anywhere else reveal the hand without starting a new game.
      skip.className = 'first-home';
      screen.append(skip);
      screen.addEventListener('click', e => {
        if (skip.contains(e.target as Node)) { e.stopImmediatePropagation(); playBot(); }
      }, { capture: true, once: true });
      host.solved(puzzle.explanation);
      if (screen.querySelector('.first-skip')) screen.addEventListener('puzzle-fall', () => skip.remove(), { once: true });
      else { skip.remove(); play.focus({ preventScroll: true }); }
      host.announce(puzzle.explanation);
      return true;
    },
    leave() {
      closed = true; off(); detach?.(); skip.remove();
      if (screen) {
        delete screen.dataset.seal;
        screen.querySelectorAll('.first-actions, .hop-hand').forEach(el => el.remove());
      }
    },
  };
}
