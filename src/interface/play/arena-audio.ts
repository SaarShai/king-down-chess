import { colorOf, G, typeOf } from '../../rules/engine';
import { onDrama, type DramaEvents, type DramaMove, type PieceName } from './drama';
import { storedChoice, storeChoice } from './saved';
import { hasSharedAudioContext, useAmbientAudio } from '../../render/audio-context';
import type { VoiceMoment } from '../../render/voice-lines';
import { soundtrack, type ReadBoard } from './score';

const KEY = 'kingdown.crowd', VOICES = 'kingdown.voices';
const VOICES_DEFAULT = true;
const CROWD_AVAILABLE = false;

/** Who has something to say about a push, a swap, a return, a promotion, a leap or castling: the best line first. */
export function special({ by, piece, pushed, swapped, promo, cast, castled, leapt }: DramaMove): [PieceName, VoiceMoment][] {
  if (pushed) return pushed.side !== by ? [['ogre', 'shoo']]
    : [[pushed.piece, 'pushed'], ...['rook', 'beast', 'ogre', 'guard'].includes(pushed.piece) ? [['ogre', 'heave'] as [PieceName, VoiceMoment]] : [], ['ogre', 'shove']];
  if (swapped && !cast) return swapped.piece === 'king' ? [['maester', 'swap-king'], ['king', 'swapped']]
    : swapped.piece === 'guard' ? [['maester', 'swap-guard'], ['maester', 'swap-friend']]
    : swapped.piece === 'pawn' ? [['maester', 'swap-pawn'], ['maester', 'swap-friend']] : [['maester', 'swap-friend']];
  if (cast?.name === 'Salvation' && piece) return [[piece, 'back']];
  if (cast?.name === 'Sacrifice' && promo) return [[promo, 'back'], ['pawn', 'given']];
  if (promo && piece === 'pawn' && !cast) return [['pawn', 'promote']];
  if (castled) return [['rook', 'castle']];
  return leapt && piece ? [[piece, 'leap']] : [];
}

/** The public event stream has no search data. Only count a turn once the board hands it over. */
export function arenaAudio(sound: boolean, game?: ReadBoard, crowdAvailable = CROWD_AVAILABLE) {
  useAmbientAudio();
  const score = soundtrack(sound, game);
  let speaking = storedChoice(VOICES, VOICES_DEFAULT ? ['on', 'off'] : ['off', 'on']) === 'on';
  let cast: DramaEvents['matchStart'] | undefined;
  let voices: typeof import('../../render/voices') | undefined, loadingVoices = false;
  const canSpeak = () => sound && speaking && match && !document.hidden;
  function warmVoices() {
    if (!game || !cast || !ready || !canSpeak() || loadingVoices || !hasSharedAudioContext()) return;
    if (voices) { voices.warm(game().pos.board, cast.you, cast.kings[cast.you]); return; }
    loadingVoices = true;
    void import('../../render/voices').then(module => {
      voices = module;
      if (cast && canSpeak()) voices.warm(game().pos.board, cast.you, cast.kings[cast.you]);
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
    cast = start;
    const { over, mode } = start;
    score.enter(over);
    voices?.reset();
    online = mode === 'online';
    match = !over;
    moves = [];
    bites = 0; mated = false;
    audience?.reset();
    warm();
  });
  // The figures speak for themselves: yours when they walk, strike, fall or stand in check. The other army stays silent.
  let bites = 0, mated = false, horn = false, crowned = false;
  const say = (piece: PieceName | null, moment: VoiceMoment, nth?: number) => {
    return !!(canSpeak() && cast) && !!voices?.say(piece, cast.kings[cast.you], moment, { nth, horn });
  };
  onDrama('moveStaged', move => {
    horn = move.check !== null;
    crowned = !!move.promo;
    if (!move.yours || move.captured.length || special(move).some(line => say(...line))) return;
    if (!move.cast) say(move.piece, 'move');
  });
  onDrama('replyMove', move => { mated = move.mate; horn = move.check !== null; });
  onDrama('undo', move => { if (move.captured.length) bites = Math.max(0, bites - 1); });
  onDrama('contact', ({ yours, piece, captured }) => {
    score.answer(yours ? 'capture' : 'loss');
    if (!cast) return;
    if (!yours) { if (captured.side === cast.you) say(captured.piece, 'fall'); return; }
    if (captured.side === cast.you) return;
    bites++;
    if (crowned && piece === 'pawn' && say('pawn', 'promote')) return;
    if (piece === 'beast' && bites > 1) { if (bites < 4) say(piece, 'again', bites - 2); }
    else say(piece, piece === 'paladin' && captured.piece !== 'pawn' ? 'leave' : 'take');
  });
  // A live rival's turn is told before the board shows it, so its answers wait for the board.
  const power = (yours: boolean) => { if (yours) score.answer('power'); else seen(() => score.answer('power')); };
  onDrama('cardPlayed', ({ yours }) => power(yours));
  onDrama('powerCast', ({ yours }) => { power(yours); if (yours) say('king', 'power'); });
  onDrama('check', ({ yours }) => {
    if (yours && online && !mated) seen(() => score.answer('check')); // a live reply has no horn
    if (yours && !mated) seen(() => say('king', 'check'));
  });
  onDrama('moveCommitted', remember);
  onDrama('replyMove', remember);
  onDrama('handOver', ({ check }) => {
    voices?.target();
    bites = 0;
    const turn = moves;
    moves = [];
    const update = score.handover(turn, check !== null);
    if (update) seen(update);
    if (audible()) seen(() => { if (audible()) audience?.turn(turn, check !== null); });
  });
  onDrama('matchEnd', ({ how, result }) => {
    seen(() => {
      score.end();
      if (audible()) audience?.end(result, how === 'checkmate' || how === 'crown');
      voices?.stop(false);
      if (result !== 'draw') {
        const won = result === 'win', name = cast && voices?.has(cast.kings[cast.you], won ? 'win' : 'lose') ? 'king' : 'guard';
        const you = cast?.you;
        if (name === 'king' || game?.().pos.board.some(code => code && colorOf(code) === you && typeOf(code) === G)) say(name, won ? 'win' : 'lose');
      }
      match = false;
    });
    moves = [];
  });
  onDrama('matchLeft', () => { score.home(); epoch++; queued = []; match = ready = false; audience?.reset(); voices?.reset(); moves = []; });
  const stop = () => { audience?.stop(); voices?.stop(); };
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : warm());
  return {
    revealed,
    boardReady(inLearn = false) { ready = true; warm(); score.ready(inLearn); },
    unlock() { score.gesture(); warm(); },
    menu: score.overlay,
    get music() { return score.enabled; },
    setMusic: score.set,
    sound(on: boolean) { sound = on; score.sound(on); if (sound) warm(); else stop(); },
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
