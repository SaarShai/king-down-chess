import { SealRound, saveSeals, sealsEarned, trapPrompt } from '../seals';
import { pieceArt } from '../piece-art';
import { guideFlight, showShot } from './shot';
import { wall } from './wall';
import { arrive, lastArc } from './relay';
import { sealLine } from './reading';
import type { DraftTurn } from '../turn';
import { onDrama } from '../drama';
import { showChain } from './chain';
import { afterWin, changeFormation, judgeSeal, readShot } from './sequence';
import { rememberPlay } from './visit';
import { endsOpening } from './path';
import { ranks } from './army';
import { action } from './action';
import { storedTrail } from '../../learn/trail';
import { spring, type PuzzleReply, type TrapBoard } from '../../daily-puzzles/spring';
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
  trap(): TrapBoard | undefined;
  bot?(): void;
  next(): void;
}

function medal(piece: string, title: string) {
  const trophy = document.createElement('span'), face = document.createElement('img');
  face.src = pieceArt(piece);
  face.alt = title;
  trophy.append(face, mark('tick'));
  return trophy;
}

export function practice(index: number, host: Host, origin: 'play' | 'practice' | 'learn' = 'practice') {
  const initial = sealsEarned();
  let round = new SealRound(index), extra: ReturnType<typeof wall> | undefined;
  let error = '', done = '', hold: AbortController | undefined;
  let arc: ReturnType<typeof lastArc>;
  let screen: HTMLElement | null = null, clear: (() => void) | undefined, closed = false;
  function readFor(ms: number, then?: () => void) {
    hold?.abort();
    const pause = hold = new AbortController();
    const timer = window.setTimeout(() => { pause.abort(); then?.(); }, ms);
    pause.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    return pause;
  }
  function advance() {
    if (closed) return;
    hold?.abort();
    // From Play the second exercise leads to the battle. A save that arrived since then closes that way.
    if (origin === 'play' && endsOpening(round.index)) { (host.bot ?? host.home)(); return; }
    if (round.index === 2) { host.next(); return; }
    const familiar = !round.index && initial < 2 && origin !== 'play' && storedTrail(1)?.beast;
    round = new SealRound(familiar ? 2 : round.index + 1);
    extra = undefined;
    void open();
  }
  const next = action('Next puzzle', advance, true);
  next.append(mark('next'));
  function secondShot() {
    if (closed || !screen?.isConnected) return;
    hold?.abort();
    if (origin !== 'practice') { advance(); return; }
    extra = wall();
    arc = lastArc(screen, extra.archer);
    void open();
  }
  const mount = onDrama('matchStart', ({ mode }) => {
    if (mode !== 'puzzle') return;
    hold?.abort();
    clear?.();
    screen = document.querySelector<HTMLElement>('.play-game[data-puzzle]')!;
    screen.querySelectorAll('.battle-skip, .first-wall, .first-actions').forEach(el => el.remove());
    screen.dataset.seal = extra ? 'wall' : ['shot', 'chain', 'trap'][round.index];
    const skip = origin === 'play' && host.bot;
    if (skip) {
      const past = action('Skip', () => { rememberPlay(); skip(); });
      past.className = 'battle-skip'; // the place that the short battle gives it
      past.setAttribute('aria-label', 'Skip to the battle'); past.append(mark('next'));
      screen.querySelector('.play-opp')?.append(past);
    }
    if (extra) {
      const flight = guideFlight(screen), row = document.createElement('div');
      row.className = 'first-chain first-wall';
      next.className = 'table-secondary';
      row.append(next); screen.append(row);
      if (!error) {
        const sentence = document.createElement('p');
        sentence.className = 'first-answer';
        sentence.textContent = round.seal.reward;
        const reader = screen.querySelector('.play-reader')!;
        reader.append(sentence);
        const prompt = extra.puzzle.prompt;
        const pause = readFor(readShot - changeFormation, () => host.announce(prompt));
        for (const event of ['pointerdown', 'keydown']) screen.addEventListener(event, () => pause.abort(), { capture: true, signal: pause.signal });
        pause.signal.addEventListener('abort', () => sentence.remove(), { once: true });
      }
      const finish = arrive(screen, extra.archer, arc, extra.helmets);
      arc = undefined;
      clear = () => { finish?.(); flight(); row.remove(); };
    } else if (!round.index) clear = showShot(screen, round);
    else clear = round.index === 1 ? showChain(screen, round) : undefined;
  });
  function portrait() { return pieceArt(['archer-w', 'beast-w', 'beast-b'][round.index]); }
  async function open(miss = '', reply = false) {
    error = miss; done = '';
    const prompt = miss || extra?.puzzle.prompt || round.instruction;
    const title = extra?.puzzle.title ?? round.seal.goal;
    await host.play({ game: extra?.game ?? round.game, prompt,
      boss: { title, tier: extra ? 'Practice' : `Exercise ${round.index + 1} of ${origin === 'play' ? 2 : 3}`, portrait: portrait() } }, !!screen);
    if (closed) return;
    if (reply) host.replay();
    // The eye reads the goal in the title. The first exercise ends without a pause for the ear, so its result comes first here.
    if (!extra || miss) host.announce(miss || `${origin === 'play' && round.index === 1 && !initial ? 'Queen captured. Next: ' : ''}${title}. ${prompt}`);
  }
  function won(reward: string) {
    done = reward;
    const delay = afterWin(round.index, !!extra, origin === 'practice');
    if (delay && screen) {
      const { signal } = readFor(delay, secondShot);
      const skip = (e: Event) => {
        if (e instanceof KeyboardEvent && (e.repeat || !['Enter', ' '].includes(e.key))) return;
        if (!(e.target as Element).closest('.play-board, .play-reader')) return;
        e.preventDefault(); e.stopPropagation();
        secondShot();
      };
      for (const event of ['click', 'keydown']) screen.addEventListener(event, skip, { signal, capture: true });
      // The solved grid becomes inert. Keep Enter on the explanation until the new grid takes focus.
      if (document.documentElement.hasAttribute('data-keys')) {
        const reader = screen.querySelector<HTMLElement>('.play-reader')!;
        reader.tabIndex = -1;
        signal.addEventListener('abort', () => reader.removeAttribute('tabindex'), { once: true });
        reader.focus({ preventScroll: true });
      }
    } else {
      const buttons = document.createElement('div');
      buttons.className = 'first-actions';
      next.className = 'table-primary';
      if (round.index === 2) {
        screen?.querySelector('.battle-skip')?.remove();
        const medals = document.createElement('div');
        medals.className = 'first-chain first-awards';
        medals.append(medal('archer-w', 'Queen captured'), medal('beast-w', 'Three in a row'), medal('beast-b', 'King trapped'));
        screen?.append(host.bot && host.army ? ranks(host.army) : medals);
        buttons.append(action(origin === 'learn' ? 'Map' : 'Home', host.home));
        buttons.append(host.bot && origin !== 'learn' ? action('Play Bot', host.bot, true) : next);
      } else {
        if (origin === 'practice' && host.bot) buttons.append(action('Play Bot', host.bot));
        if (origin === 'play' && endsOpening(round.index)) { next.replaceChildren(host.bot ? 'Fight the Shadow King' : 'Home', mark('next')); next.toggleAttribute('data-long', !!host.bot); }
        buttons.append(next);
      }
      screen?.append(buttons);
    }
    host.solved(reward);
    if (!screen?.dataset.finale && !delay) screen?.querySelector<HTMLElement>('.first-actions .table-primary')?.focus({ preventScroll: true });
    host.announce(reward);
  }
  function retry(miss: string, escape?: PuzzleReply) {
    sound('no'); pulse('refuse');
    if (screen && escape) screen.dataset.trap = 'opening';
    void open(miss).then(() => {
      if (closed || !escape) return;
      const field = host.trap();
      if (field) spring(field, escape, miss);
    });
  }
  // Let Play or Learn attach its turn reader before the first frame, even on a warm board.
  queueMicrotask(() => { if (!closed) void open(); });
  return {
    moved() {}, ended() {},
    exit: { label: origin === 'learn' ? 'Learn map' : 'Home', go: host.home },
    /** The paper of the exercise: the goal, and after the solve what the piece did. `ask`: what to press now. */
    task() {
      const last = !extra && round.index === 2;
      if (done) return { goal: extra ? extra.puzzle.title : round.index ? round.goal : 'Queen captured', line: done };
      // The first two exercises have a drawing on the paper, the third has its piece.
      return { goal: extra?.puzzle.title ?? round.seal.goal, picture: last ? portrait() : undefined, line: last ? round.replyPlayed ? 'Checkmate in one turn.' : trapPrompt[1] : '', ask: error || extra?.puzzle.prompt || round.instruction };
    },
    get sealCursor() { return extra?.archer ?? round.cursor; },
    sealLine(turn: DraftTurn, square: number | null): [string, string] | undefined {
      if (round.index === 2 && !round.replyPlayed && !error && !turn.length && square == null) {
        return [trapPrompt[0], '']; // the paper says the rest
      }
      if (!extra) return sealLine(round, turn, square);
      if (!turn.length && square == null && !error) return ['Checkmate in one.', extra.puzzle.prompt.replace(/^Mate in 1\. /, '')];
      if (turn.length && turn.steps[0].move.from === turn.steps[0].move.to) return ['It shoots from here.', 'End turn to shoot.'];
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
      if (verdict.kind === 'miss') { retry(verdict.line, verdict.escape); return true; }
      if (verdict.kind === 'reply') { void open('', true); return true; }
      saveSeals(round.index + 1);
      won(round.seal.reward);
      return true;
    },
    leave() {
      closed = true; hold?.abort(); mount(); clear?.();
      if (screen) {
        delete screen.dataset.seal;
        screen.querySelectorAll('.battle-skip, .first-wall, .first-actions, .first-awards, .first-army').forEach(node => node.remove());
      }
    },
  };
}
