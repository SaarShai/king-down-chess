import { NO_SUN, sunLight } from './sun';

/** The light of the land on the stone and on the figures. The numbers change with the land; the programs stay the same,
 * and with `uLand` at 0 they draw the evening of Sunset.ts, as before. Colours are factors of red, green and blue. */
export interface LandLight {
  /** The two kinds of square. */
  pale: number[]; deep: number[];
  /** Other squares for the Paper board, where its paper figures need them. */
  paper?: { pale: number[]; deep: number[] };
  /** Quieter squares for the middle of the board while each King has a home of his own element on it. */
  calm?: { pale: number[]; deep: number[] };
  /** The board away from the light, and in it. */
  shade: number[]; key: number[];
  /** Where the light comes from: x and y over the board (-1 to 1, y towards the player), then its start and end on that line. */
  from: number[];
  /** One pool of coloured light: its colour, then its middle, its size and how flat it lies. */
  pool: number[]; at: number[];
  /** A figure on its dark side and on its lit side, and the line of light on its upper right edge. */
  cool: number[]; warm: number[]; rim: number[];
}


const none = [1, 1, 1];
export const landLight = {
  uLand: { value: 0 }, uLandPale: { value: none }, uLandDeep: { value: none }, uLandShade: { value: none }, uLandKey: { value: none },
  uLandFrom: { value: [1, 0, -1, 1] }, uLandPool: { value: none }, uLandAt: { value: [0, 0, 1, 1] },
  uLandCool: { value: none }, uLandWarm: { value: none }, uLandRim: { value: none },
  uSun: { value: NO_SUN },
};

/** What lives on the frame of the board. The land gives the name, the wind and the beat; PixelCourt.ts draws it. */
export const edge: { land?: string; wind: number; beat: number; ask?: () => void;
  /** After a win the land of the winner takes the frame: its name, how far it has come (0 to 1), and whose picture is ready. */
  next?: string; front: number; ready?: string;
  /** After a loss with the sword the board grows cool, 0 to 1 (interface/play/after/end.ts). */
  cool?: () => number;
  /** The board has a new picture. Its canvas can be read only now (interface/play/shelf/clip-page.ts makes a clip of it). */
  seen?: (board: HTMLCanvasElement) => void } = { wind: 0, beat: 0, front: 0 };

/** The light between two lands, while one takes the board of the other. */
export const mixLight = (a: LandLight, b: LandLight, t: number): LandLight =>
  Object.fromEntries((Object.keys(a) as (keyof LandLight)[]).filter(k => k !== 'paper' && k !== 'calm').map(k => [k, (a[k] as number[]).map((v, i) => v + ((b[k] as number[])[i] - v) * t)])) as unknown as LandLight;

export function setLight(light: LandLight | undefined): void {
  const u = landLight;
  u.uLand.value = light ? 1 : 0;
  if (light) {
    u.uLandPale.value = light.pale; u.uLandDeep.value = light.deep; u.uLandShade.value = light.shade; u.uLandKey.value = light.key;
    u.uLandFrom.value = light.from; u.uLandPool.value = light.pool; u.uLandAt.value = light.at;
    u.uLandCool.value = light.cool; u.uLandWarm.value = light.warm; u.uLandRim.value = light.rim;
  }
}

/** The trial of sun.ts: sunlight on the board of a land. */
export const setSun = (sun: number[]): void => { landLight.uSun.value = sun; };

export const landUniforms = '\nuniform float uLand, uSun[20]; uniform vec3 uLandPale, uLandDeep, uLandShade, uLandKey, uLandPool, uLandCool, uLandWarm, uLandRim; uniform vec4 uLandFrom, uLandAt;\n';
/** After the evening of Sunset.ts, which keeps the light before it in `bare`. A pale stone is warmer than it is blue. */
export const stoneLight = /* glsl */ `
  vec3 plain = bare;
  if (uLand > .5) {
    float lit = smoothstep(uLandFrom.z, uLandFrom.w, dot(p, uLandFrom.xy));
    float pool = 1. - smoothstep(.1, 1., length((p - uLandAt.xy) * vec2(1., uLandAt.w)) / uLandAt.z);
    vec3 kind = diffuseColor.r > diffuseColor.b ? uLandPale : uLandDeep;
    #ifdef LAND_SQUARES
      if (landed) { kind = vec3(1.); bare *= 1.16; }
    #endif
    outgoingLight = bare * kind * (mix(uLandShade, uLandKey, lit) + uLandPool * pool) * (1. - .24 * shade);
  }
  #ifdef LAND_SQUARES
    // The evening, half as strong: on the squares of an element it would wash out light and dark at the left, and colour all of them orange at the right.
    else if (landed) outgoingLight = bare * 1.16 * mix(vec3(.90, .94, .98), vec3(1.20, 1.04, .88), smoothstep(-.6, 1.1, p.x + p.y * -.3)) * (1. - .24 * shade);
  #endif
${sunLight}`;
/** A Paper figure. The light behind it comes through the paper. */
export const figureLight = /* glsl */ `
  if (uLand > .5) outgoingLight = (bare + diffuseColor.rgb * .8 * backlight) * mix(uLandCool, uLandWarm, .22 + sun * .78);
`;
