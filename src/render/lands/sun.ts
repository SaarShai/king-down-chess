import { landAsked, type LandName } from './pick';

/** Sunlight on the board of a land. One flat tone for each whole stone, as the evening of Sunset.ts lays it on the board of today. It never moves and never glitters.
 * Only beside `?land=`, and only in the pixel look. Saar chose `land` on 26 December 2026; `&sun=off` leaves it out, the others are the lights he did not choose.
 * `&sun=evening`: the low sun of today, as strong as today, on the squares of the land.
 * `&sun=land`: the landmark behind the board is the lamp. Its colour is bright on the stones before it and fades into the dusk of that land.
 * `&sun=two`: his land shines on his half, yours on your half from your own corner, and dusk lies where they meet.
 * `&sun=frame`: the lamp of `land` on the frame of the board alone. The squares keep their colours.
 * `&sun=rays`: the lamp of `land` with three rays that have hard edges and cross the stones. */
export type Sun = 'evening' | 'land' | 'two' | 'rays' | 'frame';
const KINDS: Record<Sun, number> = { evening: 1, land: 2, two: 3, rays: 4, frame: 5 };
export const sunAsked = (search: string = globalThis.location?.search ?? ''): Sun | undefined => {
  const as = new URLSearchParams(search).get('sun') ?? 'land';
  return landAsked(search) && Object.hasOwn(KINDS, as) ? as as Sun : undefined;
};

/** Red, green and blue: factors for a stone in the light, what the light adds to a pale stone, factors for a stone far from it. And the lit edge of a figure. */
interface Colour { lit: number[]; glow: number[]; dim: number[]; rim: number[] }
const EVENING: Colour = { lit: [1.96, 1.24, .62], glow: [.26, .095, .01], dim: [.68, .86, 1.10], rim: [.34, .19, .05] };
const COLOURS: Record<LandName, Colour> = {
  frost: { lit: [.92, 1.46, 1.30], glow: [.01, .10, .07], dim: [.70, .78, 1.0], rim: [.12, .34, .30] },
  earth: { lit: [1.66, 1.18, .72], glow: [.16, .06, .006], dim: [.70, .86, 1.08], rim: [.34, .19, .05] },
  flame: { lit: [1.80, 1.04, .56], glow: [.18, .045, .004], dim: [.72, .70, .90], rim: [.42, .17, .03] },
  sky: { lit: [1.56, 1.32, .92], glow: [.13, .10, .03], dim: [.74, .84, 1.08], rim: [.34, .28, .12] },
  shadow: { lit: [1.50, 1.16, 1.66], glow: [.09, .05, .13], dim: [.68, .64, .86], rim: [.32, .22, .42] },
  spirit: { lit: [1.64, 1.20, 1.02], glow: [.16, .075, .05], dim: [.70, .70, .95], rim: [.38, .23, .16] },
};
/** The landmark stands above the f line of the board in every land; your own light comes from the near corner opposite. */
const LAMP = [.46, -1.42], OWN = [-.62, 1.42];

export const NO_SUN: number[] = Array(20).fill(0);
/** One row of numbers, so that two lands can be mixed: his light, its glow, your light, its glow, the dusk, both lamps, and which kind. */
export function sunOf(asked: Sun | undefined, his: LandName, mine: LandName = his): number[] {
  if (!asked) return NO_SUN;
  const a = asked === 'evening' ? EVENING : COLOURS[his], b = asked === 'two' ? COLOURS[mine] : a;
  return [...a.lit, ...a.glow, ...b.lit, ...b.glow, ...a.dim.map((v, i) => (v + b.dim[i]) / 2), ...LAMP, ...OWN, KINDS[asked]];
}
/** The upper right edge of every figure catches this light. */
export const rimOf = (asked: Sun, his: LandName): number[] => (asked === 'evening' ? EVENING : COLOURS[his]).rim;

/** After the light of the land. `plain` is the light before it, `p` the middle of a stone. */
export const sunLight = /* glsl */ `
  if (uSun[19] > .5) {
    float s1 = 0., s2 = 0.;
    vec2 lamp = vec2(uSun[15], uSun[16]), own = vec2(uSun[17], uSun[18]);
    if (uSun[19] < 1.5) s1 = sun;
    else {
      float far = length((p - lamp) * vec2(1.15, 1.));
      s1 = 1. - smoothstep(.35, uSun[19] == 3. ? 1.75 : 2.95, far);
      if (uSun[19] == 3.) s2 = 1. - smoothstep(.35, 1.75, length((p - own) * vec2(1.15, 1.)));
      if (uSun[19] == 4.) {
        vec2 q = vCourt - lamp;
        #ifdef LAND_SQUARES
          if (landed) q += vec2(vEdge.x - .5, .5 - vEdge.y) * .25; // this pixel of the stone
        #endif
        float slope = q.x / q.y;
        bool ray = abs(slope + .10) < .085 || abs(slope + .47) < .13 || abs(slope + .98) < .15;
        s1 = clamp(s1 * .55 + (ray ? .46 * smoothstep(3.2, .7, length(q)) : 0.), 0., 1.);
      }
    }
    vec3 dusk = vec3(uSun[12], uSun[13], uSun[14]), tone = dusk + (vec3(uSun[0], uSun[1], uSun[2]) - dusk) * s1 + (vec3(uSun[6], uSun[7], uSun[8]) - dusk) * s2;
    vec3 glow = vec3(uSun[3], uSun[4], uSun[5]) * s1 * s1 + vec3(uSun[9], uSun[10], uSun[11]) * s2 * s2;
    #ifdef LAND_SQUARES
      // A pale stone takes more of the glow than a dark one, so that light and dark stay apart.
      if (landed && uSun[19] > 4.5) {} else if (landed) outgoingLight = (plain * 1.16 * tone + glow * mix(.18, 1., smoothstep(.02, .30, dot(plain, vec3(.3, .59, .11))))) * (1. - .24 * shade); else
    #endif
    if (uLand > .5) outgoingLight *= mix(vec3(1.), tone, .8);
  }
`;
