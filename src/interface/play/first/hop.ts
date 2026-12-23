import type { Game } from '../../../game';
import { RELEASED_CARDS } from '../../../content/cards';
import { CAMPAIGN } from '../../../puzzles/campaign';
import { judgeTurn, puzzleGame } from '../../../puzzles/play';
import { ownerWords } from '../../gauntlet/view-types';
import { onDrama } from '../drama';
import { cardPicture } from '../card-picture';
import { pulse, sound } from '../fx';
import { mark } from '../insignia';
import { pieceArt } from '../piece-art';
import { action } from './action';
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
      game.undo();
      return verdict.kind === 'wrong' && verdict.trapWhy ? ownerWords(verdict.trapWhy) : 'The King gets away. Try again.';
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

/** The offer already dealt the cards. Show both players' actual hand, even when it has no Hop. */
function deal(hand: Host['hand']) {
  const row = document.createElement('div'), title = document.createElement('strong');
  row.className = 'first-chain first-army';
  title.textContent = 'Both players get these cards';
  row.append(title);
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
  const boss = { title: puzzle.title, portrait: pieceArt('queen-w'), tier: 'Practice' };
  let screen: HTMLElement | null = null, closed = false, won = false;
  let error = '';
  const skip = action('Skip', host.bot);
  skip.className = 'first-home';
  skip.append(mark('next'));
  skip.setAttribute('aria-label', 'Skip to Bot game');
  const off = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.dataset.seal = 'hop';
    screen.querySelector('.play-opp')!.prepend(skip);
  });
  async function open(miss = '') {
    error = miss;
    const prompt = miss || puzzle.prompt;
    await host.play({ game, boss, prompt }, true);
    if (!closed && !won) host.announce(prompt);
  }
  return {
    open, moved() {}, ended() {},
    sealLine(turn: { length: number }, square: number | null): [string, string] | undefined {
      if (!turn.length && square == null && !error) return ['Checkmate in one.', puzzle.prompt.replace(/^Mate in 1\. /, '')];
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
      skip.remove();
      const actions = document.createElement('div'), play = action('Play Bot', host.bot, true);
      actions.className = 'first-actions';
      actions.append(action('Home', host.home), play);
      screen.append(deal(host.hand), actions);
      host.solved(puzzle.explanation);
      if (!screen.dataset.finale) play.focus({ preventScroll: true });
      host.announce(puzzle.explanation);
      return true;
    },
    leave() {
      closed = true; off(); skip.remove();
      if (screen) {
        delete screen.dataset.seal;
        screen.querySelectorAll('.first-actions, .first-army').forEach(el => el.remove());
      }
    },
  };
}
