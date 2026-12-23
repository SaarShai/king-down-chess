import { frameAt, restBankOf, turnRoute, type RuntimeBank, type RuntimeFrame } from '../../painted/character-runtime.mjs';
import { FEEL } from '../feel-mix';
import type { AnimatedPaperPiece } from '../AnimatedPaperPiece';
import type { PaperVfxHandle } from './PaperVfx';
import { gripOf } from './Grip';

// Reuse the painted lift after release. With room for the recovery poses,
// lower the bow while still watching the target.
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
  const frames = [{ url:first.url, timeMs:0 }, { url:last.url, timeMs:144 }, { url:first.url, timeMs:602 }];
  for (const [t,timeMs] of [[.825,684],[.943,783]]) {
    const goal = bank.durationMs*t;
    const pose = bank.frames.reduce((a,b)=>Math.abs(a.timeMs-goal)<Math.abs(b.timeMs-goal) ? a : b);
    if (Math.abs(pose.timeMs-goal)<36 && pose.url!==frames.at(-1)!.url) frames.push({url:pose.url,timeMs});
  }
  return {
    ...bank, id:'aim-' + bank.id, durationMs:870, contactMs:FEEL.archer.leadMs, frames,
    effectAnchors: [{ ...lifted, timeMs:0 }, { ...drawn, timeMs:144 }],
  };
}

type Point = [number, number];
interface Gesture extends RuntimeFrame { priority: number; tip?: Point; grip?: Point; left?: Point }
interface Swing extends RuntimeBank { frames: Gesture[]; strike: Gesture }

// The overhead weapons descend in screen space. Use the three-quarter painting
// for the full drop and turn it towards the defender on either side.
function direction(piece: string, dir: string) {
  return piece === 'paladin' ? 'SE' : piece === 'knight' ? 'SW' : piece === 'pawn' ? 'E' : dir;
}

// Time in the source clip, fraction of the approach, priority, then the weapon
// point on the painted canvas. Both Knights share the same silhouette.
type Key = [number, number, number, Point?, Point?];
const hammer: Key[] = [
  [120,0,4,[613,265],[585,276]], [216,.28,2,[628,185],[599,199]],
  [345,.65,3,[655,229],[661,262]], [370,.94,1,[686,435],[660,435]], [410,1.23,5,[691,493],[661,493]],
  [120,1.74,4,[613,265],[585,276]],
];
const spear: Key[] = [
  [117,0,4,[214,202]], [233,.34,2,[180,363]], [283,.66,3,[234,399]],
  [350,.86,1,[231,405]], [543,1.37,5,[149,362]],
];
const jab: Key[] = [
  [120,0,4,[420,299]], [210,.36,2,[428,307]], [300,.7,3,[444,310]],
  [340,.92,1,[446,310]], [450,1.38,5,[446,310]],
];

/** Fit anticipation, contact and recovery to a single combat beat. */
function swing(bank: RuntimeBank): Swing | null {
  const hit = bank.contactMs;
  if (!bank.frames.length || !hit || direction(bank.character,bank.facing) !== bank.facing) return null;
  const keys: Key[] = bank.character === 'paladin' ? hammer : bank.character === 'knight' ? spear : bank.character === 'pawn' ? jab : [
    [.31*hit,0,4], [.65*hit,.39,2], [.87*hit,.7,3], [hit,.9,1], [1.38*hit,1.42,5],
  ];
  const frames = keys.map(([t, at, priority, tip, dark],i) => {
    const frame = bank.frames.reduce((a,b) => Math.abs(a.timeMs-t) <= Math.abs(b.timeMs-t) ? a : b);
    return { url:frame.url, timeMs:Math.round(at*hit), priority, tip:bank.army==='black' && dark ? dark : tip,
      grip:gripOf(bank,i,frame.timeMs), left:bank.character==='queen' ? gripOf(bank,i,frame.timeMs,true) : undefined };
  });
  return { ...bank, id:'swing-'+bank.id, durationMs:Math.round(hit*1.86), frames,
    strike:frames.find(f => f.priority===1)! };
}

export function castingPoint(bank: RuntimeBank | null | undefined, fraction: number, side: number) {
  if (!bank || bank.kind !== 'attack' || !bank.contactMs) return;
  const pose = frameAt(bank, fraction*bank.contactMs) as Gesture;
  return side<0 && pose.left ? pose.left : pose.grip;
}

/** Turn through the compass during the Paladin's leap. Use just the last
 * painting of each step, including when the turn runs backwards. */
export function chargeTurn(banks: readonly RuntimeBank[], dir: string, approachMs: number) {
  const rest = restBankOf([...banks]);
  if (!rest) return [];
  const path = turnRoute(banks.filter(b => b.kind === 'turn' && b.frames.length),rest.facing,dir) ?? [];
  return path.map(({ bank, reverse }) => {
    const frame = bank.frames[reverse ? 0 : bank.frames.length - 1];
    return { reverse, bank: { ...bank, durationMs:approachMs/path.length, frames:[{timeMs:0,url:frame.url}] } };
  });
}

const stillSpear: Point = [56,3], lightHammer: Point = [251,111], darkHammer: Point = [244,108], stillJab: Point = [280,123];
/** The effects tick just before the card. Sample its incoming pose, not last frame's texture. */
export function weaponPoint(bank?: RuntimeBank | null, fraction?: number) {
  if (bank && bank.id === bank.army+'-still') {
    if (bank.character === 'knight') return stillSpear;
    if (bank.character === 'pawn') return stillJab;
    if (bank.character === 'paladin') return bank.army === 'black' ? darkHammer : lightHammer;
  }
  const clip = bank as Swing | null;
  if (!clip?.strike?.tip) return null;
  if (fraction == null) return clip.strike.tip;
  return (frameAt(clip, fraction*clip.contactMs!) as Gesture).tip ?? clip.strike.tip;
}

/** A cold reply can join the lift. Use the board clock to keep its contact
 * frame in sync. After release, even the arrow's tail needs a steady hand. */
export async function playSwing(piece: Pick<AnimatedPaperPiece,'play'>, effect: Pick<PaperVfxHandle,'done'|'elapsedMs'>,
                                lead: number, lookup: () => RuntimeBank | null, warming: Promise<void> | null) {
  let bank = lookup();
  if (!bank && warming) {
    await warming;
    if (effect.done || effect.elapsedMs()>=lead*.42) return;
    bank = lookup();
  }
  if (bank?.contactMs) void piece.play(bank, { durationMs:lead*bank.durationMs/bank.contactMs, elapsedMs:effect.elapsedMs(), immediate:true });
}

// The selection already reads the split character file. Keep only the gesture,
// fetch only playable directions and never queue a decode on the capture tap.
export class StrikePoses {
  private readonly shots = new Map<string, RuntimeBank>();
  private readonly bites = new Map<string, RuntimeBank>();
  private readonly strikes = new Map<string, Swing>();
  private request?: AbortController;
  constructor(private readonly cache: { load(url:string): Promise<unknown>; has(url:string): boolean }) {}

  cancel() { this.request?.abort(); }

  // A reply, a replay or a quick tap may have no selection to prepare its gesture.
  async warm(army: string, dir: string, character: string, read: (signal: AbortSignal) => Promise<unknown>) {
    this.cancel();
    const request = this.request = new AbortController();
    try {
      await read(request.signal);
      if (!request.signal.aborted) await this.prepare(army,[dir],character);
    } catch { /* The standing card has its own weapon and recoil. */ }
  }

  remember = (banks: readonly RuntimeBank[]) => {
    for (const source of banks) {
      const shot = drawBow(source);
      if (shot) this.shots.set(shot.army + shot.facing, shot);
      if (source.kind==='attack' && source.character!=='archer' && source.character!=='beast') {
        const clip = swing(source);
        if (clip) this.strikes.set(source.character+source.army+source.facing,clip);
      }
      if (source.character === 'beast' && source.kind === 'attack' && source.facing === 'E') {
        // The selection usually supplies the open pose. A reply without
        // a selection needs both. Let the hold keep the jaws shut.
        const shut = source.frames.find(f => f.timeMs === source.contactMs);
        const open = source.frames.find(f => f.timeMs === 240);
        if (shut && open) this.bites.set(source.army, {
          ...source, id: 'bite', kind: 'still', durationMs: 150,
          frames: [{ url:shut.url, timeMs:0 }, { url:open.url, timeMs:82 }],
        });
      }
    }
  };

  async prepare(army: string, directions: string[], character: string) {
    const urls = new Set<string>();
    if (character === 'beast' && directions.length) {
      const bite = this.bites.get(army);
      if (bite) for (const f of bite.frames) urls.add(f.url);
    }
    const dirs = new Set(directions.map(d => direction(character,d)));
    // At most six uploads for the Archer and at most one per compass
    // direction for a Queen surrounded on every side.
    for (const dir of dirs) {
      if (character !== 'archer') {
        const bank = this.strikes.get(character+army+dir);
        if (!bank) continue;
        const budget = Math.max(1,Math.floor(6/dirs.size));
        for (const f of bank.frames) if (f.priority<=budget) urls.add(f.url);
        continue;
      }
      const shot = this.shots.get(army + dir);
      if (!shot) continue;
      const order = [shot.frames[1],shot.frames[0],...shot.frames.slice(3)];
      for (const f of order.slice(0,Math.max(1,Math.floor(6/dirs.size)))) urls.add(f.url);
    }
    await Promise.allSettled([...urls].map(url => this.cache.load('/character-runtime/'+url)));
  }

  melee(character: string, army: string, dir: string): RuntimeBank | null {
    const bank = this.strikes.get(character+army+direction(character,dir));
    if (!bank || !this.cache.has('/character-runtime/'+bank.strike.url)) return null;
    const frames = bank.frames.filter(f => this.cache.has('/character-runtime/'+f.url));
    frames[0] = { ...frames[0], timeMs:0 };
    return { ...bank, frames };
  }

  bite(army: string): RuntimeBank | null {
    const clip = this.bites.get(army);
    return clip?.frames.every(f => this.cache.has('/character-runtime/' + f.url)) ? clip : null;
  }

  ready(army: string, dir: string): RuntimeBank | null {
    const shot = this.shots.get(army + dir);
    if (!shot || !this.cache.has('/character-runtime/' + shot.frames[1].url)) return null;
    if (this.cache.has('/character-runtime/' + shot.frames[0].url)) {
      return { ...shot, frames:shot.frames.filter(f=>this.cache.has('/character-runtime/'+f.url)) };
    }
    const held = shot.effectAnchors![1];
    return { ...shot, frames: [{...shot.frames[1], timeMs:0}], effectAnchors: [held,held] };
  }
}
