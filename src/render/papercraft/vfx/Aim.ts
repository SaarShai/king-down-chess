import type { RuntimeBank } from '../../painted/character-runtime.mjs';

// A shot can reuse the two painted poses that mark the lift and the full draw.
// Keep their authored arrow sockets in the same clock as the visible hands.
export function drawBow(bank: RuntimeBank): RuntimeBank | null {
  if (bank.kind !== 'attack' || bank.character !== 'archer' || !bank.contactMs) return null;
  const release = bank.contactMs;
  const points = bank.effectAnchors?.filter(a => (a.id === 'arrow' || a.id === 'arrowhead-smoke') && a.timeMs < release);
  if (!points?.length) return null;
  const lifted = points.reduce((a,b) => Math.abs(a.timeMs-release*.61) < Math.abs(b.timeMs-release*.61) ? a : b);
  const drawn = points.at(-1)!;
  const first = bank.frames.find(f => f.timeMs === lifted.timeMs);
  const last = bank.frames.find(f => f.timeMs === drawn.timeMs);
  if (!first || !last) return null;
  return {
    ...bank, id: 'aim-' + bank.id, durationMs: 750, contactMs: 460,
    frames: [{ url:first.url, timeMs:0 }, { url:last.url, timeMs:144 }, { url:first.url, timeMs:602 }],
    effectAnchors: [{ ...lifted, timeMs:0 }, { ...drawn, timeMs:144 }],
  };
}

// The selection already reads the split character file. Keep only the gesture,
// fetch only playable directions and never queue a decode on the capture tap.
export class StrikePoses {
  private readonly shots = new Map<string, RuntimeBank>();
  private readonly bites = new Map<string, RuntimeBank>();
  constructor(private readonly cache: { load(url:string): Promise<unknown>; has(url:string): boolean }) {}

  remember = (banks: readonly RuntimeBank[]) => {
    for (const source of banks) {
      const shot = drawBow(source);
      if (shot) this.shots.set(shot.army + shot.facing, shot);
      if (source.character === 'beast' && source.kind === 'attack' && source.facing === 'E') {
        // The standing Beast and selection already give us the two open poses.
        // Only the tooth-to-tooth painting is new. Let the hold keep it shut.
        const shut = source.frames.find(f => f.timeMs === source.contactMs);
        const open = source.frames.find(f => f.timeMs === 240);
        if (shut && open) this.bites.set(source.army, {
          ...source, id: 'bite', kind: 'still', durationMs: 150,
          frames: [{ url:shut.url, timeMs:0 }, { url:open.url, timeMs:82 }],
        });
      }
    }
  };

  prepare(army: string, directions: string[], character: string): void {
    if (character === 'beast' && directions.length) {
      const bite = this.bites.get(army);
      if (bite) void this.cache.load('/character-runtime/' + bite.frames[0].url).catch(() => {});
    }
    if (character !== 'archer') return;
    const dirs = new Set(directions);
    // At most six uploads, even when all six shots are legal.
    for (const dir of dirs) {
      const shot = this.shots.get(army + dir);
      if (shot) for (const f of shot.frames.slice(dirs.size > 2 ? 1 : 0, 2)) {
        void this.cache.load('/character-runtime/' + f.url).catch(() => {});
      }
    }
  }

  bite(army: string): RuntimeBank | null {
    const clip = this.bites.get(army);
    return clip?.frames.every(f => this.cache.has('/character-runtime/' + f.url)) ? clip : null;
  }

  ready(army: string, dir: string): RuntimeBank | null {
    const shot = this.shots.get(army + dir);
    if (!shot || !this.cache.has('/character-runtime/' + shot.frames[1].url)) return null;
    if (this.cache.has('/character-runtime/' + shot.frames[0].url)) return shot;
    const held = shot.effectAnchors![1];
    return { ...shot, frames: [{...shot.frames[1], timeMs:0}], effectAnchors: [held,held] };
  }
}
