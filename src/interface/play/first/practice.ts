import { SealRound, saveSeals } from '../seals';
import { guideFlight, showShot } from './shot';
import { wall } from './wall';
import { arrive, lastArc } from './relay';
import { sealLine } from './reading';
import type { DraftTurn } from '../turn';
import { onDrama } from '../drama';
import { showChain } from './chain';
import { mark } from '../insignia';
import { pulse, sound } from '../fx';
import type { Game } from '../../../game';
import './practice.css';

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

function trophyRow(screen: HTMLElement, next: HTMLButtonElement, line: string) {
  next.className = 'table-secondary';
  const track = document.createElement('div'), trophy = document.createElement('span'), queen = document.createElement('img');
  track.className = 'first-chain first-wall';
  queen.src = '/ui/pieces/queen-b.webp';
  queen.alt = 'Queen captured';
  trophy.append(queen, mark('tick'));
  const title = document.createElement('strong');
  title.textContent = line;
  track.append(trophy, title, next);
  screen.append(track);
  return track;
}

export function practice(index: number, host: Host) {
  let round = new SealRound(index), extra: ReturnType<typeof wall> | undefined;
  let timer: number | undefined, error = '';
  let arc: ReturnType<typeof lastArc>;
  let screen: HTMLElement | null = null, clear: (() => void) | undefined, closed = false;
  function advance() {
    if (closed) return;
    clearTimeout(timer);
    if (round.index) { host.next(); return; }
    round = new SealRound(1);
    extra = undefined;
    void open();
  }
  const next = action('Next puzzle', advance, true);
  next.append(mark('next'));
  const mount = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    clear?.();
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.querySelectorAll('.first-home, .first-wall, .first-actions').forEach(el => el.remove());
    const name = screen.querySelector<HTMLElement>('.play-opponent-name')!;
    name.textContent = extra?.puzzle.title ?? round.seal.goal;
    name.parentElement!.title = error || extra?.puzzle.prompt || round.instruction;
    screen.querySelector<HTMLImageElement>('.play-opp .profile-portrait')!.src = portrait();
    screen.dataset.seal = extra ? 'wall' : round.index ? 'chain' : 'shot';
    const back = action('Home', host.home);
    back.className = 'first-home';
    back.prepend(mark('back'));
    screen.querySelector('.play-opp')?.prepend(back);
    if (extra) {
      const flight = guideFlight(screen), row = trophyRow(screen, next, error ? 'Queen captured' : round.goal);
      const finish = arrive(screen, extra.archer, arc);
      arc = undefined;
      clear = () => { finish?.(); flight(); row.remove(); };
    } else clear = round.index ? showChain(screen, round) : showShot(screen, round);
  });
  function portrait() { return '/ui/pieces/' + (round.index ? 'beast' : 'archer') + '-w.webp'; }
  async function open(miss = '') {
    error = miss;
    const prompt = miss || extra?.puzzle.prompt || round.instruction;
    const title = extra?.puzzle.title ?? round.seal.goal;
    await host.play({ game: extra?.game ?? round.game, prompt,
      boss: { title, tier: 'Practice', portrait: portrait() } }, !!screen);
    if (!closed) host.announce(prompt);
  }
  function won(reward: string) {
    if (!round.index && !extra && screen) {
      screen.querySelector('.first-flight')?.remove();
      trophyRow(screen, next, round.goal);
    } else {
      const buttons = document.createElement('div');
      buttons.className = 'first-actions';
      next.className = 'table-primary';
      buttons.append(action('Play Bot', host.bot), next);
      screen?.append(buttons);
    }
    host.solved(reward);
    if (!screen?.dataset.finale) next.focus({ preventScroll: true });
    host.announce(reward);
  }
  function retry(miss: string) {
    sound('no'); pulse('refuse');
    void open(miss);
  }
  void open();
  return {
    moved() {}, ended() {},
    sealLine(turn: DraftTurn, square: number | null): [string, string] | undefined {
      if (!extra) return sealLine(round, turn, square);
      if (!turn.length && square == null && !error) return ['Checkmate in one.', extra.puzzle.prompt.replace(/^Mate in 1\. /, '')];
      if (turn.length && turn.steps[0].move.from === turn.steps[0].move.to) return ['The Archer stays put.', 'Shot ready. End turn to confirm.'];
    },
    turnDone(game: Game) {
      if (closed || game !== (extra?.game ?? round.game)) return false;
      if (extra) {
        const miss = extra.finish();
        if (miss) retry(miss);
        else { clear?.(); won(extra.puzzle.explanation); }
        return true;
      }
      if (round.solved) return true;
      const played = game.history.at(-1)!;
      if (played.lan !== round.seal.turns[0]) {
        game.undo();
        retry(round.miss(played.move));
        return true;
      }
      round.solved = true;
      saveSeals(round.index + 1);
      const title = screen?.querySelector('.play-opponent-name');
      if (title) title.textContent = round.index ? round.goal : 'Queen captured';
      won(round.seal.reward);
      if (!round.index) {
        timer = window.setTimeout(() => {
          if (closed || !screen?.isConnected) return;
          arc = lastArc(screen);
          extra = wall();
          void open();
        }, 560);
      }
      return true;
    },
    leave() { closed = true; clearTimeout(timer); mount(); clear?.(); },
  };
}
