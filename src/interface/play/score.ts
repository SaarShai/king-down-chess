import type { Game } from '../../game';
import { getSharedAudioContext, hasSharedAudioContext } from '../../render/audio-context';
import type { Music, VisibleBoard } from '../../render/music';
import type { Answer } from '../../render/music-score';
import type { DramaMove } from './drama';
import { storedChoice, storeChoice } from './saved';
import { slowLink } from '../../render/slow-link';

const KEY = 'kingdown.music';
const MUSIC_DEFAULT = true;
export type ReadBoard = () => Pick<Game, 'pos' | 'context' | 'inCheck'>;

/** Keep music out of the startup graph. A menu can start on a gesture. The score needs a visible board. */
export function soundtrack(sound: boolean, game?: ReadBoard) {
  const override = new URLSearchParams(globalThis.location?.search).get('music');
  let enabled = override === '1' || (override !== '0' && storedChoice(KEY, MUSIC_DEFAULT ? ['on', 'off'] : ['off', 'on']) === 'on');
  let page: 'home' | 'entering' | 'match' | 'result' = 'home';
  let overlay = false, unlocked = false, fresh = true, loading = false;
  let music: Music | undefined;
  let leaveMenu: ReturnType<typeof setTimeout> | undefined;
  // On a slow link the music (3 MB) waits until the player turns it on in this visit.
  let spare = override !== '1' && slowLink();
  const audible = () => enabled && !spare && sound && unlocked && !document.hidden;
  function visible(check?: boolean): VisibleBoard {
    const current = game!(), { board, marks } = current.pos;
    return { rules: current.context, position: { board, marks }, check: check ?? current.inCheck };
  }

  function sync() {
    if (!audible()) { music?.stop(); return; }
    if (page === 'result' && !overlay) return;
    if (page === 'entering' || loading || !hasSharedAudioContext()) return;
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (!music || music.ctx !== ctx) {
      loading = true;
      void import('../../render/music').then(({ Music }) => {
        loading = false;
        if (!audible() || ctx.state === 'closed') return;
        music?.dispose();
        music = new Music(ctx);
        fresh = true;
        sync();
      }).catch(() => { loading = false; });
      return;
    }
    if (fresh && page === 'match' && game) { music.open(visible()); fresh = false; }
    music.play(page === 'home' || overlay ? 'menu' : 'match');
  }
  function menu(on: boolean) {
    clearTimeout(leaveMenu);
    overlay = on;
  }
  document.addEventListener('visibilitychange', sync);
  globalThis.navigator?.serviceWorker?.addEventListener('controllerchange', () => music?.keep());

  return {
    get enabled() { return enabled && !spare; },
    set(on: boolean) { enabled = on; spare = false; storeChoice(KEY, on ? 'on' : 'off'); sync(); },
    sound(on: boolean) { sound = on; sync(); },
    gesture() { unlocked = true; sync(); },
    enter(over: boolean) { if (page === 'result' || over) music?.stop(); page = over ? 'result' : 'entering'; menu(false); fresh = true; sync(); },
    // Learn shares its board with Daily and Practice, but keeps the map's music.
    ready(inLearn = false) { if (page === 'entering') page = inLearn ? 'home' : 'match'; sync(); },
    overlay(on: boolean) {
      if (on) { menu(true); sync(); }
      // Closing the sheet can lead straight to Home or Guide. Keep that menu playing in between.
      else if (overlay) leaveMenu = setTimeout(() => { menu(false); if (page === 'result') music?.stop(); sync(); }, 120);
    },
    /** Take the snapshot at handover. A live remote turn must finish appearing before we use it. */
    handover(moves: readonly DramaMove[], check: boolean) {
      if (page !== 'match' || !music || !game || !audible()) { fresh = true; return; }
      const board = visible(check);
      const facts = { captures: moves.reduce((n, move) => n + move.captured.length, 0), cast: moves.some(move => move.cast !== null) };
      return () => { if (page === 'match' && audible()) music?.turn(board, facts,
        moves.length ? document.querySelector?.<HTMLElement>('.play-game[data-land]')?.dataset.land : undefined); };
    },
    /** A capture, a loss, a check or a power: the music answers it at once, on its own beat. */
    answer(event: Answer) { if (page === 'match' && audible()) music?.answer(event); },
    end(result?: 'win' | 'loss' | 'draw') {
      if (page === 'result') return;
      const play = page === 'match' && audible();
      page = 'result'; menu(false);
      if (play && result) void music?.finish(result);
      else music?.stop();
    },
    home() { page = 'home'; menu(false); sync(); },
  };
}
