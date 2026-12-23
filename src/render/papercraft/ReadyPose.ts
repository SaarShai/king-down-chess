import { connected, type RuntimeBank } from '../painted/character-runtime.mjs';
import type { Sole } from './FootLight';

// Only the chosen frames load. A planted final pose replaces the track, so no idle loop is needed.
type Draw = 'nock' | 'crest' | 'taut';
type Beat = readonly [clip: string, atMs: number, holdMs: number, draw?: Draw];
const gesture = (clip: string, ...steps: [number, number][]): Beat[] =>
  steps.map(([t, hold]) => [clip, t, hold]);

// Only stances that change footprint. Values follow the planted soles in the selected art.
const planted: Record<string, readonly Sole[]> = {
  archer: [[-8, 8, 0], [11, 21, 2]],
  knight: [[-20, -8, 0], [20, 39, 0]],
  paladin: [[-24, -8, 0], [19, 37, 0]],
  maester: [[-25, -7, 1], [15, 33, 0]],
  rook: [[-32, -12, 2], [8, 29, 1]],
  queen: [[-26, 36, 1]],
  'king-mud': [[-19, -9, 0], [17, 26, 6]],
  'king-frost': [[-22, -5, 0], [3, 23, 3]],
  'king-shadow': [[0, 9, 0], [29, 33, 2]],
};

const poses: Record<string, readonly Beat[]> = {
  // Raise the wrist bow, nock the bolt, lift just past the line of aim and settle once.
  archer: [
    ...gesture('attack-W', [100, 42], [198, 45], [255, 45], [310, 42]),
    ['attack-W', 365, 64, 'nock'], ['attack-W', 365, 47, 'taut'],
    ['attack-W', 365, 89, 'crest'], ['attack-W', 365, 1, 'taut'],
  ],
  beast: [['attack-E', 120, 88], ['attack-E', 240, 55], ['idle-chain-pull', 375, 48], ['idle-chain-pull', 542, 58], ['idle-chain-pull', 750, 1]],
  guard: [['walk-S', 80, 96], ['walk-S', 240, 60], ['contraction', 1000, 1]],
  pawn: [...gesture('idle-crouch-shield', [583, 56], [917, 50]), ...gesture('turn-E-SE', [45, 46], [90, 49]), ['attack-SE', 160, 1]],
  knight: [['turn-E-SE', 60, 55], ...gesture('attack-SE', [67, 58], [117, 62], [167, 54], [200, 1])],
  bishop: gesture('book', [250, 60], [458, 70], [625, 65], [833, 1]),
  rook: gesture('idle-slam', [200, 62], [367, 51], [550, 51], [800, 90], [650, 1]),
  queen: gesture('idle-rose-spin', [250, 50], [458, 74], [750, 47], [958, 51], [1167, 51], [1333, 56], [1500, 1]),
  ogre: [...gesture('idle-clap', [250, 71], [542, 84]), ...gesture('attack-SE', [129, 69], [193, 1])],
  paladin: gesture('attack-S', [120, 69], [168, 52], [192, 53], [216, 74], [192, 1]),
  maester: [...gesture('turn-S-SW', [75, 57], [30, 60]), ...gesture('attack-S', [98, 82], [195, 1])],
  'king-frost': gesture('attack-SE', [35, 66], [52, 58], [85, 67], [115, 1]),
  'king-flame': gesture('idle-fist-to-chest', [375, 58], [583, 68], [750, 55], [1042, 1]),
  'king-shadow': [...gesture('turn-SE-S', [45, 52], [105, 54]), ...gesture('turn-S-SW', [51, 53], [103, 1])],
  'king-mud': gesture('attack-SE', [60, 82], [90, 52], [150, 70], [210, 1]),
  'king-spirit': gesture('attack-SE', [155, 62], [235, 60], [270, 52], [322, 60], [385, 1]),
  'king-stratus': gesture('attack-SE', [120, 68], [220, 57], [300, 59], [360, 57], [420, 1]),
};

export function readyTrack(banks: readonly RuntimeBank[]) {
  const first = banks[0];
  if (!first) return [];
  const { character, army } = first;
  const steps = poses[character] ?? [];
  return steps.flatMap(([clip, t, durationMs, draw], i) => {
    const source = banks.find(b => b.id === clip || b.id === `${army}-${clip}`);
    if (!source?.frames.length) return [];
    const frame = source.frames.reduce((a, b) => Math.abs(a.timeMs - t) <= Math.abs(b.timeMs - t) ? a : b);
    if (source.kind === 'attack' && frame.timeMs >= (source.contactMs ?? 0)) return [];
    const url = draw ? `/ui/papercraft/${draw}-${army[0]}.webp` : frame.url;
    const bank: RuntimeBank & { planted?: readonly Sole[] } = {
      ...source, id: 'ready-' + (draw ?? source.id), kind: 'still', durationMs: 1,
      frames: [{ url, timeMs: 0 }],
    };
    if (draw || i === steps.length - 1) bank.planted = planted[character];
    // Register the painted boots on the same plane across clips of different sizes.
    if (draw) {
      bank.canvasSize = [324, 252];
      bank.pivot = [156, 217];
      bank.bodyHeightPx = bank.registrationHeightPx = 190;
    }
    if (clip === 'walk-S') bank.pivot = [source.pivot[0], army === 'white' ? 349 : t === 80 ? 359 : 351];
    return [{ bank, durationMs, reverse: false, loop: false }];
  });
}

// A missing or cold animation index need not hold up a tap. The split package also
// publishes each character separately. Keep just its ready frames, local to this board.
export function readyLibrary(onLoad?: (banks: readonly RuntimeBank[]) => void) {
  const tracks = new Map<string, ReturnType<typeof readyTrack>>();
  return async (character: string, army: string, banks: readonly RuntimeBank[], signal: AbortSignal) => {
    if (signal.aborted) return [];
    const key = character + '.' + army;
    const cached = tracks.get(key);
    if (cached) return cached;
    if (!banks.length && connected() && typeof location !== 'undefined') {
      const r = await fetch(`/character-runtime/parts/${key}.json`, { signal });
      if (!r.ok || signal.aborted) return [];
      const part = await r.json();
      if (Array.isArray(part?.banks)) banks = part.banks.filter((b: RuntimeBank) => b.character === character && b.army === army);
    }
    if (character === 'archer' || character === 'beast') onLoad?.(banks);
    const track = readyTrack(banks);
    if (track.length) tracks.set(key, track);
    return track;
  };
}
