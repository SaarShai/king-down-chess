import type { GameRules } from '../game-rules';
import { momentKind } from '../moment';
import { colorOf, typeOf, N, P, G, M, O, K, PLAIN_KINGS, type Move, type Position } from '../rules/engine';
import { movementSample, playArmour, playChainHit, playDaylightSound, signature, snd, stopSelection, type SamplePlayback } from './sfx';

/** What the scene tells contact(): the chain hit number, the piece type and the kind of blow. */
export type ContactOptions = { combo?: number; pieceType?: string; kind?: 'capture' | 'shove' | 'sacrifice' | 'shot' };
const ELEMENTS = { flame: 'fire', frost: 'ice', stratus: 'wind', mud: 'mud', spirit: 'spirit', shadow: 'shadow' } as const;

/**
 * A move's sounds. `now` plays as the move starts: a launch (shot, swap) or a quiet move. `hit` plays
 * when the board shows the contact: a shove, a chain or a capture.
 */
export function soundsFor(kind: ReturnType<typeof momentKind>, m: Move): { now: 'shot' | 'swap' | 'move' | null; hit: 'shove' | 'chain' | 'capture' | null } {
  const hit = kind === 'shove' || kind === 'shoveGuard' ? 'shove'
    : kind === 'chain' || kind === 'reaver' ? 'chain'
    : m.captures.length || m.selfRemove ? 'capture' : null;
  const now = kind === 'shot' || kind === 'deathTouch' || kind === 'strikeCapture' || kind === 'lob' || kind === 'strike' ? 'shot'
    : kind === 'swap' || kind === 'swapKing' ? 'swap'
    : !hit ? 'move' : null;
  return { now, hit };
}

const FOOT_GAP_MS = 90, HEAVY_FEET = new Set(['rook', 'ogre', 'beast', 'paladin', 'guard', 'knight']);

/** `pixel`: the Pixel figures stand there. Their Queen has no sword, and their Bishop has a dagger. */
export function boardSounds({ pixel }: { pixel?: () => boolean } = {}) {
  let knightTake = false, pawnTake = false, round = 0;
  let growling = false;
  let trod = -Infinity, left = false;
  const cues = new Set<SamplePlayback>();
  function cue(playback: SamplePlayback) { cues.add(playback); void playback.done.then(() => cues.delete(playback)); return playback; }
  return {
    // Signature beats for the scene: each plays its foley file, or a warm synth while the file loads.
    archerDraw: signature.archerDraw,
    archerRelease: signature.archerRelease,
    archerHit: signature.archerHit,
    ogreShove: signature.ogreShove,
    /** The snarl swells for a quarter second. Start it with the crouch so it peaks at contact. */
    windUp(id: string, combo: number) {
      growling = id.startsWith('beast-maul');
      if (growling) signature.beastSnarl(Math.min(2, combo));
      else if (id === 'queen-sweep') { if (!pixel?.()) signature.drawSteel(); }
      else if (id === 'paladin-lance') signature.swingHammer();
      else if (id === 'ogre-slam' || id === 'rook-ram') signature.brace();
    },
    meleeHit(piece: string) {
      switch (piece) {
        case 'queen': return pixel?.() ? signature.vines : signature.cutSteel;
        case 'knight': return signature.plunge;
        case 'ogre': return signature.ogreShove;
        case 'pawn': return signature.jab;
        case 'bishop': return pixel?.() ? signature.dagger : signature.glass;
        case 'maester': return signature.chime;
        case 'king': return signature.decree;
        case 'rook': return signature.ram;
      }
      return undefined;
    },
    beastChain(combo = 0) { playChainHit(combo,true); if (!growling && combo <= 0) signature.beastSnarl(); growling = false; },
    paladinSacrifice: signature.paladinSacrifice,
    landThump: signature.landThump,
    /** A sole comes down in a painted walk. Two feet, two pitches; a long walk has more soles than an ear can tell apart, so the nearest ones stay silent. */
    footfall(piece: string) {
      const now = performance.now(); if (now - trod < FOOT_GAP_MS) return;
      trod = now; left = !left; signature.footfall((HEAVY_FEET.has(piece) ? .85 : 1.35) * (left ? 1 : 1.07));
    },
    promote: signature.promote,
    castle: signature.castle,
    swapWhoosh: signature.swapWhoosh,
    /** The elemental cue of a king: 'Flame', 'frost', 'king-mud' and so on. An unknown name is silent. */
    kingElement(kingId: string) {
      const key = Object.keys(ELEMENTS).find(name => kingId.toLowerCase().includes(name)) as keyof typeof ELEMENTS | undefined;
      if (key) playDaylightSound(ELEMENTS[key]);
    },
    stop() { growling = false; round++; for (const playback of cues) playback.cancel(); cues.clear(); stopSelection(); },
    /** sceneLaunch: the scene plays the launch beat itself (the archer's draw and release, the swap's whoosh), so `now` stays silent for a shot or a swap. */
    move(before: Position, action: Move, rules: GameRules, animated: boolean, current: () => boolean, armour: boolean, silent = false, sceneLaunch = false) {
      if (silent) return { start() {}, contact(_handledByScene?: boolean, _opts?: ContactOptions) {}, finish() {} };
      const own = round;
      const sounds = soundsFor(momentKind(before, action), action);
      const piece = before.board[action.from], type = typeOf(piece), side = colorOf(piece);
      const travels = armour && action.from !== action.to && action.drop === undefined;
      const ordinary = travels && !action.swap && sounds.now !== 'shot' && sounds.now !== 'swap';
      const knight = ordinary && type === N, pawn = ordinary && type === P;
      const moves = !action.pass && !action.pushes && (ordinary || travels && [G, M, O, K].includes(type) && (!action.swap || type === M));
      const movement = moves ? movementSample(type, rules.rules.kings[side]?.king ?? PLAIN_KINGS[side]) : undefined;
      const hidden = () => typeof document !== 'undefined' && document.hidden;
      const take = knightTake ? 'B' : 'A';
      if (knight) { knightTake = !knightTake; cue(playArmour(`knightLeap${take}`)); }
      if (pawn) { cue(playArmour(pawnTake ? 'pawnWalkB' : 'pawnWalkA')); pawnTake = !pawnTake; }
      if (!animated && !hidden() && movement) cue(playArmour(movement));
      const launchByScene = sceneLaunch && (sounds.now === 'shot' || sounds.now === 'swap');
      if (action.power === 'salvation') signature.arrive(); // a lost figure comes back: nobody walks
      else if (sounds.now && !launchByScene && !((knight || pawn || movement) && sounds.now === 'move')) snd[sounds.now]();
      let struck = false, playback: SamplePlayback | undefined;
      const live = () => current() && own === round;
      return {
        start() {
          if (animated && movement && live() && !hidden()) playback = cue(movement === 'bishopMove' || movement === 'shadowKingMove' ? playArmour(movement) : playArmour(movement, true));
        },
        /** The blow lands. With `handledByScene`, the scene plays its own hit sound, so this one stays silent. */
        contact(handledByScene = false, opts: ContactOptions = {}) {
          if (struck || !current()) return;
          struck = true;
          if (knight && own === round) cue(playArmour(`knightLand${take}`));
          if (handledByScene) return;
          const hit = opts.kind ?? sounds.hit;
          if (hit === 'sacrifice') signature.paladinSacrifice();
          else if (hit === 'shot') signature.archerHit();
          else if (hit === 'chain' && opts.combo !== undefined) playChainHit(opts.combo);
          else if (hit === 'shove' && opts.pieceType?.toLowerCase() === 'ogre') signature.ogreShove();
          else if (hit) snd[hit]();
        },
        // On a normal end, stop the loop and let the current take finish.
        finish() { if (live()) playback?.finish(); else playback?.cancel(); },
      };
    },
  };
}
