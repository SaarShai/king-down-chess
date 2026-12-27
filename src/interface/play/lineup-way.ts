
export type Kind = 'shuffle' | 'step' | 'swap';
export interface Leg { from: number; to: number; start: number; end: number; front: boolean }
/** One place of the new row and the way of the piece that ends there. `was`: another piece begins the way and changes in the air, where the hop is highest. */
export interface Way { file: number; piece: string; was?: string; legs: readonly Leg[] }

/** One film picture. */
export const F = 1000 / 60;
const range = [0, 1, 2, 3, 4, 5, 6, 7] as const;
/** Which place of the new row each piece of the old one takes. Equal pieces keep their order, and a piece that leaves gives its way to one that comes. */
export function match(from: string, to: string): number[] {
  const way = range.map(() => -1), free = new Set<number>(range), take = (i: number, j: number) => { way[i] = j; free.delete(j); };
  for (const same of [(i: number, j: number) => from[i] === to[j] && i === j, (i: number, j: number) => from[i] === to[j], () => true]) for (const i of range) if (way[i] < 0) { const j = [...free].find(j => same(i, j)); if (j !== undefined) take(i, j); }
  return way;
}
const mix = <T>(list: T[], random: () => number) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
/** Every order comes from another in two waves in which pieces only change places in pairs: each ring of a permutation is two mirrors. */
export function waves(way: readonly number[]): [number[], number[]] {
  const a = [...range] as number[], b = [...range] as number[], seen = new Set<number>(); let turn = 0;
  for (const first of range) {
    const ring: number[] = []; for (let at = first as number; !seen.has(at); at = way[at]) { seen.add(at); ring.push(at); } const n = ring.length; if (n < 2) continue;
    // A single pair goes in one of the two waves.
    if (n === 2) { const wave = turn++ % 2 ? b : a; wave[ring[0]] = ring[1]; wave[ring[1]] = ring[0]; continue; }
    ring.forEach((at, i) => { a[at] = ring[(n - i) % n]; b[at] = ring[(n + 1 - i) % n]; });
  }
  return [a, b];
}
export function plan(from: string, to: string, kind: Kind, random: () => number = Math.random): Way[] {
  const way = match(from, to), all: number[][] = [];
  let rest = way;
  if (kind === 'shuffle') {
    // The first wave mixes three pairs, one of them across the whole row.
    const [far, near] = random() < .5 ? [0, 7] : [1, 7], others = mix(range.filter(i => i !== far && i !== near), random), first = [...range] as number[];
    for (const [a, b] of [[far, near], [others[0], others[1]], [others[2], others[3]]]) { first[a] = b; first[b] = a; }
    all.push(first); rest = range.map(i => way[first[i]]);
  }
  all.push(...waves(rest).filter(wave => wave.some((j, i) => j !== i)));
  const at = [...range] as number[], ways = range.map(i => ({ legs: [] as Leg[], free: 0, i })), slow = kind === 'swap';
  all.forEach((wave, n) => {
    const begin = n * (kind === 'shuffle' ? 22 : 24); let pairs = 0, moved = 0;
    for (const i of range) {
      const j = wave[i]; if (j <= i) continue; const low = pairs++ % 2 === 0;
      for (const one of ways.filter(w => at[w.i] === i || at[w.i] === j)) {
        const here = at[one.i], there = here === i ? j : i, far = j - i, start = Math.max(begin + moved++, one.free), end = start + (slow ? 24 + 3.2 * far : 15 + 1.9 * far);
        one.legs.push({ from: here, to: there, start: start * F, end: end * F, front: (there > here) === low }); one.free = end;
      }
    }
    for (const w of ways) at[w.i] = wave[at[w.i]];
  });
  return ways.map(({ legs, i }) => {
    const file = way[i], piece = to[file], was = from[i] === piece ? undefined : from[i];
    // A piece that changes without a way hops where it stands.
    return { file, piece, legs: was && !legs.length ? [{ from: file, to: file, start: i * F, end: (i + 17) * F, front: false }] : legs, ...was && { was } };
  });
}

const clamp = (t: number) => Math.max(0, Math.min(1, t));
/** Fast through the crossing, and a clean stop. */
const along = (t: number) => .16 * t + .84 * t * t * t * (10 + t * (-15 + 6 * t));
/** Up early, and down with weight. */
const hop = (t: number) => { const u = t ** .84; return 4 * u * (1 - u); };
/** Where a piece is at a moment: its file, how high, how far to the front (both in dots of the film, where a square is 75.7 dots wide). */
export function at(way: Way, ms: number): { file: number; lift: number; near: number; piece: string } {
  const { legs } = way, leg = legs.filter(leg => ms >= leg.start).at(-1) ?? legs[0]; if (!leg) return { file: way.file, lift: 0, near: 0, piece: way.piece };
  const t = clamp((ms - leg.start) / (leg.end - leg.start)), far = Math.abs(leg.to - leg.from), high = leg.front ? 9 + .35 * far : 16 + .6 * far, changed = changes(way);
  const landed = ms >= leg.end && ms < leg.end + 2 * F;
  return { file: leg.from + (leg.to - leg.from) * along(t), lift: landed ? -1 : high * hop(t), near: Math.sin(Math.PI * t) * (leg.front ? 5 + .25 * far : -4 - .08 * far) * Number(far > 0), piece: way.was && ms < changed ? way.was : way.piece };
}
/** The hop in which a piece changes is its longest one, and it changes at the top of it. */
function changes({ legs }: Way): number { const leg = legs.reduce((a, b) => Math.abs(b.to - b.from) > Math.abs(a.to - a.from) ? b : a); return leg.start + .44 * (leg.end - leg.start); }
/** A square of the film, in its dots. */
export const DOTS = 75.7;
