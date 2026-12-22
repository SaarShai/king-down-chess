import { connected, type RuntimeBank } from '../painted/character-runtime.mjs';

// Sample the original paintings. The Archer stops at full draw, before the arrow leaves.
// The Beast closes its jaws, then raises its head against the chain. The Guard plants
// his lifted boot and brings both plates together. The final frame holds without a loop.
type Beat = readonly [clip: string, atMs: number, holdMs: number];
const poses: Record<string, readonly Beat[]> = {
  archer: [['attack-W', 80, 50], ['attack-W', 160, 55], ['attack-W', 236, 55], ['attack-W', 310, 52], ['attack-W', 365, 1]],
  beast: [['attack-E', 120, 88], ['attack-E', 240, 55], ['idle-chain-pull', 375, 48], ['idle-chain-pull', 542, 58], ['idle-chain-pull', 750, 1]],
  guard: [['walk-S', 80, 96], ['walk-S', 240, 60], ['contraction', 1000, 1]],
};

export function readyTrack(banks: readonly RuntimeBank[]) {
  const first = banks[0];
  if (!first) return [];
  const { character, army } = first;
  const gesture = character === 'pawn' ? 'idle-crouch-shield' : character === 'knight' ? 'salute' : '';
  const idle = banks.find(b => b.kind === 'idle' && b.id.endsWith(gesture));
  const steps = poses[character] ?? (idle ? [240, 460, 750].map((t): Beat => [idle.id, t, t === 750 ? 1 : 70]) : []);
  return steps.flatMap(([clip, t, durationMs]) => {
    const source = banks.find(b => b.id === clip || b.id === `${army}-${clip}`);
    if (!source?.frames.length) return [];
    const frame = source.frames.reduce((a, b) => Math.abs(a.timeMs - t) <= Math.abs(b.timeMs - t) ? a : b);
    if (source.kind === 'attack' && frame.timeMs >= (source.contactMs ?? 0)) return [];
    const bank: RuntimeBank = {
      ...source, id: 'ready-' + source.id, kind: 'still', durationMs: 1,
      frames: [{ url: frame.url, timeMs: 0 }],
    };
    // Register the step by the standing boot, not the centre of the walking cycle.
    if (clip === 'walk-S') bank.pivot = [source.pivot[0], army === 'white' ? 349 : t === 80 ? 359 : 351];
    return [{ bank, durationMs, reverse: false, loop: false }];
  });
}

// A missing or cold animation index need not hold up a tap. The split package also
// publishes each character separately. Keep just its ready frames, local to this board.
export function readyLibrary() {
  const tracks = new Map<string, ReturnType<typeof readyTrack>>();
  return async (character: string, army: string, banks: readonly RuntimeBank[], signal: AbortSignal) => {
    const key = character + '.' + army;
    const cached = tracks.get(key);
    if (cached) return cached;
    if (!banks.length && connected() && typeof location !== 'undefined') {
      const r = await fetch(`/character-runtime/parts/${key}.json`, { signal });
      if (!r.ok) return [];
      const part = await r.json();
      if (Array.isArray(part?.banks)) banks = part.banks.filter((b: RuntimeBank) => b.character === character && b.army === army);
    }
    const track = readyTrack(banks);
    if (track.length) tracks.set(key, track);
    return track;
  };
}
