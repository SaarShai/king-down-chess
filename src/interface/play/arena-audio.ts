import { onDrama, type DramaEvents } from './drama';
import { storedChoice, storeChoice } from './saved';
import { hasSharedAudioContext } from '../../render/audio-context';

const KEY = 'kingdown.crowd';

/** The public event stream has no search data. Only count a turn once the board hands it over. */
export function arenaAudio(sound: boolean) {
  let enabled = storedChoice(KEY, ['on', 'off']) === 'on';
  let match = false, ready = false, online = false, epoch = 0;
  let queued: (() => void)[] = [];
  // A live remote turn is confirmed before the board plays it. Wait for that playback too.
  function seen(run: () => void) {
    if (online) queued.push(run);
    else run();
  }
  function revealed(playback?: Promise<void>) {
    const own = epoch, work = queued;
    queued = [];
    const play = () => { if (own === epoch) for (const run of work) run(); };
    if (playback) void playback.then(play).catch(() => {});
    else play();
  }
  let audience: typeof import('../../render/crowd') | undefined, loading = false;
  const audible = () => sound && enabled && match && !document.hidden;
  function warm() {
    if (!ready || !audible() || loading || !hasSharedAudioContext()) return;
    if (audience) { audience.warm(); return; }
    loading = true;
    void import('../../render/crowd').then(crowd => {
      audience = crowd;
      if (audible()) crowd.warm();
    }).catch(() => {}).finally(() => { loading = false; });
  }
  let moves: DramaEvents['moveCommitted'][] = [];
  const remember = (move: DramaEvents['moveCommitted']) => { moves.push(move); };
  onDrama('matchStart', ({ over, mode }) => {
    online = mode === 'online';
    match = !over;
    moves = [];
    audience?.reset();
    warm();
  });
  onDrama('moveCommitted', remember);
  onDrama('replyMove', remember);
  onDrama('handOver', ({ check }) => {
    const turn = moves;
    moves = [];
    if (audible()) seen(() => { if (audible()) audience?.turn(turn, check !== null); });
  });
  onDrama('matchEnd', ({ how, result }) => {
    seen(() => {
      if (audible()) audience?.end(result, how === 'checkmate');
      match = false;
    });
    moves = [];
  });
  onDrama('matchLeft', () => { epoch++; queued = []; match = false; audience?.reset(); moves = []; });
  document.addEventListener('visibilitychange', () => document.hidden ? audience?.stop() : warm());
  return {
    revealed,
    boardReady() { ready = true; warm(); },
    sound(on: boolean) { sound = on; if (sound) warm(); else audience?.stop(); },
    get crowd() { return enabled; },
    setCrowd(on: boolean) {
      enabled = on;
      storeChoice(KEY, on ? 'on' : 'off');
      if (on) warm(); else audience?.stop();
    },
    warm,
  };
}
