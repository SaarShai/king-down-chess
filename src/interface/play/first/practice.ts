import { SealRound, saveSeals, sealsEarned } from '../seals';
import { pieceArt } from '../piece-art';
import { guideFlight, showShot } from './shot';
import { wall } from './wall';
import { arrive, lastArc } from './relay';
import { sealLine } from './reading';
import type { DraftTurn } from '../turn';
import { onDrama } from '../drama';
import { showChain } from './chain';
import { judgeSeal } from './sequence';
import { rememberPlay } from './visit';
import { ranks } from './army';
import { storedTrail } from '../../learn/trail';
import { mark } from '../insignia';
import { pulse, sound } from '../fx';
import type { Game } from '../../../game';
import './practice.css';

interface Host {
  army?: Game;
  play(board: { game: Game; prompt: string; boss: { title: string; tier: string; portrait: string } }, replace: boolean): Promise<void>;
  solved(line: string): void;
  announce(line: string): void;
  home(): void;
  replay(): void;
  bot?(): void;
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

function medal(piece: string, title: string) {
  const trophy = document.createElement('span'), face = document.createElement('img');
  face.src = pieceArt(piece);
  face.alt = title;
  trophy.append(face, mark('tick'));
  return trophy;
}
function trophyRow(screen: HTMLElement, next: HTMLButtonElement, line: string) {
  next.className = 'table-secondary';
  const track = document.createElement('div');
  track.className = 'first-chain first-wall';
  const title = document.createElement('strong');
  title.textContent = line;
  track.append(medal('queen-b', 'Queen captured'), title, next);
  screen.append(track);
  return track;
}

export function practice(index: number, host: Host, origin: 'play' | 'practice' | 'learn' = 'practice') {
  const initial = sealsEarned();
  let round = new SealRound(index), extra: ReturnType<typeof wall> | undefined;
  let timer: number | undefined, error = '';
  let arc: ReturnType<typeof lastArc>;
  let screen: HTMLElement | null = null, clear: (() => void) | undefined, closed = false;
  function cancelAdvance() {
    clearTimeout(timer);
    screen?.removeEventListener('puzzle-fall', afterFall);
  }
  function afterFall() { timer = window.setTimeout(advance, 880); }
  function advance() {
    if (closed) return;
    cancelAdvance();
    if (round.index === 2) { host.next(); return; }
    const familiar = !round.index && initial < 2 && origin !== 'play' && storedTrail(1)?.beast;
    round = new SealRound(familiar ? 2 : round.index + 1);
    extra = undefined;
    void open();
  }
  const next = action('Next puzzle', advance, true);
  next.append(mark('next'));
  const mount = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    if (!screen && origin === 'play') rememberPlay();
    clear?.();
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.querySelectorAll('.first-home, .first-wall, .first-actions').forEach(el => el.remove());
    const name = screen.querySelector<HTMLElement>('.play-opponent-name')!;
    name.textContent = extra?.puzzle.title ?? round.seal.goal;
    name.parentElement!.title = error || extra?.puzzle.prompt || round.instruction;
    screen.querySelector<HTMLImageElement>('.play-opp .profile-portrait')!.src = portrait();
    screen.dataset.seal = extra ? 'wall' : ['shot', 'chain', 'trap'][round.index];
    const skip = origin === 'play' && host.bot;
    const back = skip ? action('Skip', skip) : action(origin === 'learn' ? 'Map' : 'Home', host.home);
    back.className = 'first-home';
    if (skip) { back.setAttribute('aria-label', 'Skip to Bot game'); back.append(mark('next')); }
    else back.prepend(mark('back'));
    screen.querySelector('.play-opp')?.prepend(back);
    if (extra) {
      const flight = guideFlight(screen), row = document.createElement('div');
      row.className = 'first-chain first-wall';
      row.append(next); screen.append(row);
      const finish = arrive(screen, extra.archer, arc, extra.helmets);
      arc = undefined;
      clear = () => { finish?.(); flight(); row.remove(); };
    } else if (!round.index) clear = showShot(screen, round);
    else clear = round.index === 1 ? showChain(screen, round) : undefined;
  });
  function portrait() { return pieceArt(['archer-w', 'beast-w', 'beast-b'][round.index]); }
  async function open(miss = '', reply = false) {
    error = miss;
    const prompt = miss || extra?.puzzle.prompt || round.instruction;
    const title = extra?.puzzle.title ?? round.seal.goal;
    await host.play({ game: extra?.game ?? round.game, prompt,
      boss: { title, tier: 'Practice', portrait: portrait() } }, !!screen);
    if (closed) return;
    if (reply) host.replay();
    host.announce(prompt);
  }
  function won(reward: string) {
    if (!round.index && !extra && screen) {
      screen.querySelector('.first-flight')?.remove();
      trophyRow(screen, next, round.goal);
    } else {
      const buttons = document.createElement('div');
      buttons.className = 'first-actions';
      next.className = 'table-primary';
      if (round.index === 2) {
        screen?.querySelector('.first-home')?.remove();
        const medals = document.createElement('div');
        medals.className = 'first-chain first-awards';
        medals.append(medal('archer-w', 'Queen captured'), medal('beast-w', 'Three in a row'), medal('beast-b', 'King trapped'));
        screen?.append(host.bot && host.army ? ranks(host.army) : medals);
        buttons.append(action(origin === 'learn' ? 'Map' : 'Home', host.home));
        buttons.append(host.bot && origin !== 'learn' ? action('Play Bot', host.bot, true) : next);
      } else {
        if (origin === 'practice' && host.bot) buttons.append(action('Play Bot', host.bot));
        buttons.append(next);
      }
      screen?.append(buttons);
    }
    host.solved(reward);
    if (extra || round.index === 1) {
      if (screen?.dataset.finale) screen.addEventListener('puzzle-fall', afterFall, { once: true });
      else timer = window.setTimeout(advance, 1600);
    }
    // The first shot advances on its own. Only keyboard users need focus on the brief shortcut.
    if (!screen?.dataset.finale && (round.index || extra || document.documentElement.hasAttribute('data-keys'))) {
      (screen?.querySelector<HTMLElement>('.first-actions .table-primary') ?? next).focus({ preventScroll: true });
    }
    host.announce(reward);
  }
  function retry(miss: string) {
    sound('no'); pulse('refuse');
    void open(miss);
  }
  // Let Play or Learn attach its turn reader before the first frame, even on a warm board.
  queueMicrotask(() => { if (!closed) void open(); });
  return {
    moved() {}, ended() {},
    get sealCursor() { return extra?.archer ?? round.cursor; },
    sealLine(turn: DraftTurn, square: number | null): [string, string] | undefined {
      if (round.index === 2 && !round.replyPlayed && !error && !turn.length && square == null) {
        return ['Play Black.', round.instruction.replace(/^Play Black\. /, '')];
      }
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
      const verdict = judgeSeal(round);
      if (verdict.kind === 'idle') return true;
      if (verdict.kind === 'miss') { retry(verdict.line); return true; }
      if (verdict.kind === 'reply') { void open('', true); return true; }
      saveSeals(round.index + 1);
      const title = screen?.querySelector('.play-opponent-name');
      if (title) title.textContent = round.index ? round.goal : 'Queen captured';
      won(round.seal.reward);
      if (!round.index) {
        timer = window.setTimeout(() => {
          if (closed || !screen?.isConnected) return;
          if (origin !== 'practice') { advance(); return; }
          extra = wall();
          arc = lastArc(screen, extra.archer);
          void open();
        }, 560);
      }
      return true;
    },
    leave() {
      closed = true; cancelAdvance(); mount(); clear?.();
      if (screen) {
        delete screen.dataset.seal;
        screen.querySelectorAll('.first-home, .first-wall, .first-actions, .first-awards, .first-army').forEach(node => node.remove());
      }
    },
  };
}
