import { onDrama, type DramaEvents } from './drama';
import { storedChoice, storeChoice } from './saved';
import { hasSharedAudioContext } from '../../render/audio-context';

const KEY = 'kingdown.crowd', VOICES = 'kingdown.voices';
const VOICES_DEFAULT = false;
const CROWD_AVAILABLE = false;

/** The public event stream has no search data. Only count a turn once the board hands it over. */
export function arenaAudio(sound: boolean, board?: () => Uint8Array, crowdAvailable = CROWD_AVAILABLE) {
  let speaking = storedChoice(VOICES, VOICES_DEFAULT ? ['on', 'off'] : ['off', 'on']) === 'on';
  let cast: DramaEvents['matchStart'] | undefined;
  let voices: typeof import('../../render/voices') | undefined, loadingVoices = false;
  const canSpeak = () => sound && speaking && match && !document.hidden;
  function warmVoices() {
    if (!board || !cast || !ready || !canSpeak() || loadingVoices || !hasSharedAudioContext()) return;
    if (voices) { voices.warm(board(), cast.you, cast.kings[cast.you]); return; }
    loadingVoices = true;
    void import('../../render/voices').then(module => {
      voices = module;
      if (cast && canSpeak()) voices.warm(board(), cast.you, cast.kings[cast.you]);
    }).catch(() => {}).finally(() => { loadingVoices = false; });
  }
  let enabled = crowdAvailable && storedChoice(KEY, ['on', 'off']) === 'on';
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
    warmVoices();
    if (!ready || !audible() || loading || !hasSharedAudioContext()) return;
    if (audience) { audience.warm(); return; }
    loading = true;
    void import('../../render/crowd').then(crowd => {
      audience = crowd;
      if (audible()) crowd.warm();
    }).catch(() => {}).finally(() => { loading = false; });
  }
  let moves: DramaEvents['moveCommitted'][] = [];
  const remember = (move: DramaEvents['moveCommitted']) => { moves.push(move); voices?.move(move); };
  onDrama('matchStart', start => {
    const { over, mode } = cast = start;
    voices?.reset();
    online = mode === 'online';
    match = !over;
    moves = [];
    audience?.reset();
    warm();
  });
  const yieldToHit = (move: DramaEvents['moveStaged']) => { if (move.captured.length || move.cast) voices?.fade(); };
  onDrama('moveStaged', yieldToHit);
  onDrama('replyMove', yieldToHit);
  onDrama('moveCommitted', remember);
  onDrama('replyMove', remember);
  onDrama('handOver', ({ check }) => {
    voices?.target();
    const turn = moves;
    moves = [];
    if (audible()) seen(() => { if (audible()) audience?.turn(turn, check !== null); });
  });
  onDrama('matchEnd', ({ how, result }) => {
    seen(() => {
      if (audible()) audience?.end(result, how === 'checkmate');
      match = false;
      voices?.stop();
    });
    moves = [];
  });
  onDrama('matchLeft', () => { epoch++; queued = []; match = ready = false; audience?.reset(); voices?.reset(); moves = []; });
  const stop = () => { audience?.stop(); voices?.stop(); };
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : warm());
  return {
    revealed,
    boardReady() { ready = true; warm(); },
    sound(on: boolean) { sound = on; if (sound) warm(); else stop(); },
    target(square: number) { voices?.target(square); },
    tap(square: number, piece: number) {
      return canSpeak() && cast && voices?.tap(square, piece, cast.kings[cast.you]);
    },
    get voices() { return speaking; },
    setVoices(on: boolean) {
      speaking = on;
      storeChoice(VOICES, on ? 'on' : 'off');
      if (on) warmVoices(); else voices?.stop();
    },
    get crowd() { return crowdAvailable ? enabled : undefined; },
    setCrowd(on: boolean) {
      if (!crowdAvailable) return;
      enabled = on;
      storeChoice(KEY, on ? 'on' : 'off');
      if (on) warm(); else audience?.stop();
    },
    warm,
  };
}
