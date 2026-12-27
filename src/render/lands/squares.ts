import * as THREE from 'three';
import { onePixel } from '../papercraft/PixelGrid';
import { landAsked, type LandName } from './pick';

/** Squares made of the land itself: ice on a dark sea, cracked earth, stones on lava, clouds in the sky. After the board of the first King Down (2014).
 * Only beside `?land=`. The whole board is the land; `&squares=stone` keeps the stone of today. Trials for later: `&squares=home`: as on the board of 2014, each King has a pyramid of his own
 * element before him, six squares, four and two, and the middle stays stone. Nothing here loads a picture.
 * `&squares=halves`: every square belongs to one of the two Kings, so no square is special and nobody looks for a rule. */
type Asked = 'land' | 'home' | 'halves';
export const squaresAsked = (search: string = globalThis.location?.search ?? ''): Asked | undefined => {
  const as = new URLSearchParams(search).get('squares') ?? 'land';
  return landAsked(search) && ['land', 'home', 'halves'].includes(as) ? as as Asked : undefined;
};
export const ofLand = squaresAsked(), homes = !!ofLand && ofLand !== 'land', halves = ofLand === 'halves';

/** The tones of a face: a crack, worn, plain, lit, the far rim, the near side of the plate, what lies between the plates, and two for what grows there. */
const CUT = 0, WORN = 1, PLAIN = 2, LIT = 3, TONES = 9;
export const FACE_WIDE = 96, FACE_TALL = 72, KINDS = 16, DECAL = 20;

interface Kind {
  /** One colour for each tone. */
  inks: string;
  /** How round the corners are, how rough the edge is (below zero: the arcs of a cloud) and how thick the plate looks. All 0: no plate, one surface from edge to edge. */
  plate: [round: number, rough: number, thick: number];
  face: 'floe' | 'sea' | 'clay' | 'stone' | 'cloud' | 'air' | 'slab' | 'sand' | 'pond';
  decal?: 'grass' | 'petals' | 'thorns' | 'wisp' | 'pads' | 'brash';
}
interface Squares { pale: Kind; deep: Kind; /** The gap glows less towards the middle of the board: its colour there. */ calm?: string; tufts?: boolean }

export const SQUARES: Record<LandName, Squares> = {
  frost: {
    pale: { inks: '4c79a5 6c8eb0 7899b7 85a4be abbecc 3b6fa4 1f5f8c e6f0f7 93b1cc', plate: [6, 4, 4], face: 'floe' },
    deep: { inks: '034a75 014e7b 015381 055c8b 015381 015381 1f618d d3e2ee 7ba3cd', plate: [0, 0, 0], face: 'sea', decal: 'brash' },
  },
  earth: {
    pale: { inks: '907245 a38656 aa8e5e b19668 bea77c 7c5c2f 2e2a1c 8aa63c 5c7a2e', plate: [4, 3, 3], face: 'clay' },
    deep: { inks: '394b1a 405321 495e23 4f6526 667c37 313f18 2e2a1c 8aa63c 465c26', plate: [4, 3, 3], face: 'clay' }, tufts: true,
  },
  flame: {
    pale: { inks: '68564c 958479 9c8b80 a39287 b6a89c 6f5a51 a83a16 d8661f 8c3216', plate: [6, 3, 3], face: 'stone' },
    deep: { inks: '352423 573c3b 5d413f 624441 75534f 3d2928 a83a16 d8661f 9a3a18', plate: [6, 3, 3], face: 'stone' }, calm: '5e2418',
  },
  sky: {
    pale: { inks: '7370ab 8784b2 9390b7 9f9cbd b5b2c3 6360a5 4a74bd f6f4fb c3c1e4', plate: [7, -1, 5], face: 'cloud' },
    deep: { inks: '244b92 285097 2d559c 345da2 2d559c 2d559c 4a74bd d4d2ec 9a9bd2', plate: [0, 0, 0], face: 'air', decal: 'wisp' },
  },
  shadow: {
    pale: { inks: '60566b 887c96 9589a3 a197ae b5acc3 675b77 1b0f24 9a4fc0 5c2a78', plate: [2, 3, 4], face: 'slab' },
    deep: { inks: '38134b 5f2a7d 6b338f 753d99 8e50b2 431a5d 1b0f24 c07ae8 2a1538', plate: [2, 3, 4], face: 'slab', decal: 'thorns' },
  },
  spirit: {
    pale: { inks: '86697c 9d818a a78c8e b09897 c2aba4 73597e 3a2f5a f5b7c8 e08aa8', plate: [3, 1, 3], face: 'sand' },
    deep: { inks: '453d86 4b438e 524a98 5a53a2 524a98 524a98 524a98 f5b7c8 6fa08c', plate: [0, 0, 0], face: 'pond', decal: 'pads' },
  },
};

type Dot = (x: number, y: number, tone: number) => void;
const dice = (seed: number) => { let s = seed; return (n = 1) => (s = s * 16807 % 2147483647) / 2147483647 * n; };

/** Lines one pixel wide where two plates meet, with a lit pixel under each: Voronoi cells on a loose grid. */
function plates(dot: Dot, roll: (n?: number) => number, wide: number, tall: number, loose: number, keep: number): void {
  const cols = Math.ceil(FACE_WIDE / wide) + 2, rows = Math.ceil(FACE_TALL / tall) + 2, ox = roll(wide), oy = roll(tall);
  const hearts = Array.from({ length: cols * rows }, (_, i) => [(i % cols - .5 + (Math.floor(i / cols) % 2) * .5 + (roll() - .5) * loose) * wide - ox, (Math.floor(i / cols) - .5 + (roll() - .5) * loose) * tall - oy]);
  // Plates that are not kept melt into their neighbour, so that some stones stay whole.
  const one = hearts.map((_, i) => roll() < keep ? i : Math.max(0, i - 1));
  const own = (x: number, y: number) => { let best = 1e9, at = 0; hearts.forEach(([a, b], i) => { const d = (x - a) ** 2 + ((y - b) * wide / tall) ** 2; if (d < best) { best = d; at = i; } }); return one[at]; };
  const map = new Int16Array(FACE_WIDE * FACE_TALL).map((_, i) => own(i % FACE_WIDE, Math.floor(i / FACE_WIDE)));
  for (let y = 0; y < FACE_TALL - 1; y++) for (let x = 0; x < FACE_WIDE - 1; x++) {
    const i = y * FACE_WIDE + x, down = map[i] !== map[i + FACE_WIDE], over = map[i] !== map[i + 1];
    if (down || over) { dot(x, y, CUT); if (down) dot(x, y + 1, LIT); } 
  }
}

/** The face of one kind, sixteen in all: eight pale, eight deep. y runs down from the far edge. */
function draw(face: Kind['face'], dot: Dot, roll: (n?: number) => number, kind: number): void {
  const W = FACE_WIDE, H = FACE_TALL, run = (x: number, y: number, w: number, tone: number) => { for (let i = 0; i < w; i++) dot(Math.round(x) + i, Math.round(y), tone); };
  const patch = (cx: number, cy: number, w: number, h: number, tone: number) => { for (let y = 0; y < h; y++) { const half = w / 2 * (1 - Math.abs((y + .5) / h * 2 - 1) ** 2 * .8); run(cx - half + Math.floor(roll(3)), cy - h / 2 + y, Math.round(half * 2), tone); } };
  const crack = (x: number, y: number, dx: number, bends: number) => { for (let i = 0; i < bends; i++) { const w = 2 + Math.floor(roll(4)); for (let j = 0; j < w; j++) { dot(Math.round(x), Math.round(y), CUT); dot(Math.round(x), Math.round(y) + 1, LIT); x += dx; } y += roll() < .7 ? 1 : 2; } return [x, y]; };
  if (face === 'clay') { patch(30 + roll(36), 22 + roll(28), 30, 12, WORN); plates(dot, roll, 27, 20, .75, .88); }
  if (face === 'stone') {
    // Broken rock: two or three flat facets that meet in straight edges, a chip here and there, and one crack.
    const turn = roll(3.1), a = Math.cos(turn), b = Math.sin(turn), turn2 = turn + 1 + roll(1.1), c = Math.cos(turn2), d = Math.sin(turn2), o = roll(16) - 8, o2 = roll(20) - 10;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x - 48) * .8, v = y - 36, one = u * a + v * b + o, two = u * c + v * d + o2;
      if (one > 0 && two > 0) dot(x, y, LIT); else if (one < -6 && two < 4) dot(x, y, WORN);
    }
    if (kind % 8 < 6) { const [x, y] = crack(roll() < .5 ? 16 + roll(10) : 66 + roll(12), 12 + roll(16), kind % 2 ? 1 : -1, 6 + roll(5)); if (kind % 3 === 0) crack(x, y, kind % 2 ? -1 : 1, 4); }
    for (let i = 0; i < 3; i++) run(22 + roll(50), 16 + roll(40), 2 + roll(2), CUT);
  }
  if (face === 'slab') {
    for (let i = 0; i < 3; i++) patch(24 + roll(48), 16 + roll(42), 16 + roll(12), 4 + roll(3), i ? WORN : LIT);
    if (kind % 8 < 6) { const [x, y] = crack(26 + roll(20), 12 + roll(14), kind % 2 ? 1 : -1, 6 + roll(4)); if (kind % 3) crack(x, y, kind % 2 ? -1 : 1, 3); }
  }
  if (face === 'floe') {
    // Flat facets, as if cut with a knife, and one or two long cracks.
    const lean = 1.3 + roll(1.2), at = 18 + roll(30);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = x + y * lean - at; if (d > 0 && d < 26) dot(x, y, LIT); else if (d > 58 && d < 80) dot(x, y, WORN); }
    if (kind % 8 < 6) { const [x, y] = crack(kind % 2 ? 22 + roll(14) : 72 - roll(14), 14 + roll(10), kind % 2 ? 1 : -1, 7 + roll(5)); if (kind % 2) crack(x - 14, y - 6, -1, 3 + roll(2)); }
  }
  if (face === 'sea' || face === 'pond') for (let i = 0; i < (face === 'sea' ? 11 : 7); i++) { const y = 6 + i * (face === 'sea' ? 6 : 9) + roll(3), x = 8 + roll(60), w = 8 + roll(14); run(x, y, w, i % 3 ? WORN : LIT); if (face === 'sea') run(x + w - 2, y + 1, 4 + roll(4), i % 3 ? WORN : LIT); }
  if (face === 'air') for (let i = 0; i < 3; i++) patch(20 + roll(56), 12 + roll(48), 26 + roll(18), 3, i ? WORN : LIT);
  if (face === 'cloud') {
    // Soft heaps: a lit cap over a shaded foot, the far ones first.
    for (const [cx, cy, r] of [[30 + roll(8), 22, 13], [60 + roll(8), 20, 14], [46, 32 + roll(4), 16], [26 + roll(6), 44, 12], [68 + roll(5), 45, 13]]) for (let y = -r; y <= r; y++) for (let x = -Math.round(r * 1.3); x <= r * 1.3; x++) {
      const d = (x / 1.3) ** 2 + y * y; if (d > r * r) continue;
      const low = (x / 1.3 + 2) ** 2 + (y + 3) ** 2; dot(Math.round(cx) + x, Math.round(cy) + y, y > 0 && low > (r - 1) ** 2 ? WORN : y < -r * .35 ? LIT : PLAIN);
    }
  }
  if (face === 'sand') for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // A raked garden: long lines in one slow bend. No rings: a ring on a square means Holy Light.
    const step = (y + Math.round(Math.sin(x / 15 + kind * 1.7) * 2.4) + kind * 3) % 8; if (step === 0) dot(x, y, WORN); else if (step === 1) dot(x, y, LIT);
  }
}

/** What lies in a near corner of some squares. x runs from the edge of the square, y up from its near edge. */
function grow(decal: NonNullable<Kind['decal']>, dot: Dot, roll: (n?: number) => number, kind: number): void {
  const art: Record<typeof decal, string[]> = {
    grass: [], wisp: kind % 2 ? ['....77777.......', '..777777777.....', '7777777777777777', '..88888888888...'] : ['......7777......', '7777777777777...', '...8888888......'],
    petals: ['..7..', '.777.', '..7..'], brash: kind % 2 ? ['..777....', '.777778..', '.88888...'] : ['.7777......', '777777..77.', '888888.7778', '........88.'],
    thorns: ['8...........', '88..7.......', '.88.8.......', '..888...7...', '....888.8...', '......8888..', '.........888'],
    pads: kind % 2 ? ['..8888......', '.888888..7..', '888888..777.', '.8888...7.7.'] : ['...8888..', '.7.88888.', '777.8888.', '.7.......'],
  };
  if (kind % 8 > 4) return;
  const rows = art[decal], x0 = 3 + Math.floor(roll(4)), y0 = 4 + Math.floor(roll(4));
  rows.forEach((row, j) => [...row].forEach((c, i) => { if (c !== '.') dot(x0 + i, y0 + rows.length - 1 - j, +c); }));
}

const rgb = (hex: string) => [0, 2, 4].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });

/** One byte for each pixel of the sixteen faces, then of their corners, and the colours of both kinds. */
export function landSquares(land: LandName): { faces: Uint8Array<ArrayBuffer>; pale: number[]; deep: number[]; platePale: number[]; plateDeep: number[]; calm: number[]; tufts: number } {
  const own = SQUARES[land], tall = (FACE_TALL + DECAL) * KINDS, faces = new Uint8Array(FACE_WIDE * tall).fill(PLAIN);
  faces.fill(255, FACE_WIDE * FACE_TALL * KINDS);
  for (let kind = 0; kind < KINDS; kind++) {
    const { face, decal } = kind < 8 ? own.pale : own.deep, roll = dice(4177 + kind * 733);
    for (let i = 0; i < 5; i++) roll();
    draw(face, (x, y, tone) => { if (x >= 0 && x < FACE_WIDE && y >= 0 && y < FACE_TALL) faces[((FACE_TALL - 1 - y) + kind * FACE_TALL) * FACE_WIDE + x] = tone; }, roll, kind);
    if (decal) grow(decal, (x, y, tone) => { if (x >= 0 && x < FACE_WIDE && y >= 0 && y < DECAL) faces[(FACE_TALL * KINDS + kind * DECAL + y) * FACE_WIDE + x] = tone; }, roll, kind);
  }
  const inks = (kind: Kind) => kind.inks.split(' ').flatMap(rgb);
  return { faces, pale: inks(own.pale), deep: inks(own.deep), platePale: own.pale.plate, plateDeep: own.deep.plate, calm: own.calm ? rgb(own.calm) : [-1, 0, 0], tufts: Number(!!own.tufts) };
}

const none = () => { const inks = () => ({ value: new Array(TONES * 3).fill(0) as number[] }), plate = () => ({ value: [0, 0, 0] }); return { landInk: inks(), landPlate: plate(), landInkB: inks(), landPlateB: plate() }; };
const sheet = () => ({ value: null as THREE.Texture | null }), calm = () => ({ value: [-1, 0, 0] });
/** What the stones of the board read (PixelStone.ts). Until a land opens, `landOn` is 0 and the stones look as in any match.
 * `B` is the land of the winner. It grows in each square, from his side to the far side, while `landTake` goes from 0 to 1.
 * `landHome`: each King has his own squares (1) or his own half (2); how much of the board the winner has (0 to 1); who that is, the near King (1), the far one (-1), or after a draw both, up to the middle (0); how far each home has run out from its King's side (0 to 1). `B` is then the near King's. */
export const landSquare = { both: { landOn: { value: 0 }, landFaces: sheet(), landCalm: calm(), landTufts: { value: 0 }, landFacesB: sheet(), landCalmB: calm(), landTuftsB: { value: 0 }, landTake: { value: -1 }, landHome: { value: [Number(homes) + Number(halves), 0, 1, 1] } }, pale: none(), deep: none() };

const worn: { ''?: LandName; B?: LandName } = {};
const lay = (land: LandName | undefined, side: '' | 'B'): void => {
  if (worn[side] === land) return;
  worn[side] = land;
  const { both, pale, deep } = landSquare, faces = both[`landFaces${side}`];
  faces.value?.dispose(); faces.value = null;
  if (!land) return;
  const of = landSquares(land), map = new THREE.DataTexture(of.faces, FACE_WIDE, of.faces.length / FACE_WIDE, THREE.RedFormat);
  map.unpackAlignment = 1; map.needsUpdate = true;
  faces.value = map; both[`landCalm${side}`].value = of.calm; both[`landTufts${side}`].value = of.tufts;
  pale[`landInk${side}`].value = of.pale; pale[`landPlate${side}`].value = of.platePale; deep[`landInk${side}`].value = of.deep; deep[`landPlate${side}`].value = of.plateDeep;
};
export function dressSquares(land: LandName | undefined): void { landSquare.both.landOn.value = Number(!!land); lay(land, ''); }
/** The squares of the winner, ready to come, or none. */
export function winSquares(land: LandName | undefined): void { landSquare.both.landTake.value = land ? 0 : -1; lay(land, 'B'); }

export const squareHead = /* glsl */ `
  uniform sampler2D landFaces, landFacesB; uniform vec3 landInk[${TONES}], landInkB[${TONES}], landCalm, landCalmB, landPlate, landPlateB; uniform float landTufts, landTuftsB, landOn, landTake, landHome[4];
  bool taken, landed; float crest;
  vec3 landTone(int i) { return taken ? landInkB[i] : landInk[i]; }
  int landFace(ivec2 at) { return int((taken ? texelFetch(landFacesB, at, 0).r : texelFetch(landFaces, at, 0).r) * 255. + .5); }
  float rolled(int a, int side) { return fract(sin(float(a) * 12.9898 + float(side) * 78.233 + vFace * 3.717) * 43758.5453); }
  float landDice(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
  float landTuft(vec2 p) {
    vec2 c = floor(p), f = p - c; f = f * f * (3. - 2. * f);
    return mix(mix(landDice(c), landDice(c + vec2(1., 0.)), f.x), mix(landDice(c + vec2(0., 1.)), landDice(c + 1.), f.x), f.y);
  }
  int rough(int at, int side) {
    float edge = taken ? landPlateB.y : landPlate.y;
    if (edge >= 0.) {
      ${onePixel ? `// A torn line that moves one pixel at a time, with a chip here and there, as fine as the drawing of a figure.
      int n = at / 6; float f = float(at - n * 6) / 6.; f = f * f * (3. - 2. * f);
      return int(mix(rolled(n, side), rolled(n + 1, side), f) * (edge + .6) + (rolled(at, side + 11) > .84 ? .55 : 0.));` : 'return int(rolled(at / 5, side) * edge);'}
    }
    float x = mod(float(at + side * 4) + vFace * 3., 13.) - 6.; // the arcs of a cloud
    return int(7. - sqrt(max(0., 49. - x * x)));
  }
`;
/** In place of the stone's own face. \`du\` and \`dv\` are one pixel of the board on the face (PixelStone.ts). */
export const squareDrawn = /* glsl */ `
  taken = false; crest = 9.; landed = vKind == 0. && landOn > .5; bool blend = false;
  if (landed) {
    bool homes = landHome[0] > .5;
    float grow = homes ? landHome[1] : max(landTake, 0.), from = !homes ? 1. : landHome[2] == 0. ? sign(vCourt.y) : landHome[2];
    // One front over stones and gaps alike. It creeps on in round tufts of small blocks, and leads in the middle, where the winner stands.
    float late = 0., up = 0.;
    if (grow > 0. && grow < 1. || homes && landHome[3] > 0. && landHome[3] < 1.) {
      vec2 at = ${onePixel ? 'vec2(vCourt.x * 4. + vEdge.x + 8.5, (1. - vCourt.y) * 4. + vEdge.y + 8.5)' : '(floor(vec2(vCourt.x * 4. + vEdge.x + 8.5, (1. - vCourt.y) * 4. + vEdge.y + 8.5) * 16.) + .5) / 16.'};
      up = at.y - 9.; late = .55 * abs(at.x - 9.) + landTuft(at * 1.7) * 1.1 + landTuft(at * 4.3) * .5${onePixel ? ' + (landTuft(at * 13.) - .5) * .26 + (landTuft(at * 31.) - .5) * .1' : ''};
    }
    float ahead = grow < 1. ? grow * (homes && landHome[2] == 0. ? 7.8 : 12.4) - (from > 0. ? up : 8. - up) - late : 9.;
    bool grown = grow > 0. && ahead > 0.;
    crest = grown && grow < 1. ? ahead : 9.;
    taken = landTake >= 0. && grown;
    if (homes) {
      bool half2 = landHome[0] > 1.5;
      float out0 = landHome[3] * (half2 ? 7.8 : 5.4) - (vCourt.y > 0. ? up : 8. - up) - late;
      bool home = (half2 || (1. + abs(vCourt.x) - abs(vCourt.y)) * 4. < 3.5) && landHome[3] > 0. && (landHome[3] >= 1. || out0 > 0.); // six squares, four and two
      if (home && !grown && landHome[3] < 1.) crest = out0;
      landed = grown || home;
      float own = vCourt.y;
      // Where the halves meet, each element runs a few pixels into the other, and never further: the squares keep their light and dark.
      if (half2 && !grown && abs(own) < .2) {
        float reach = floor(landTuft(vec2(floor((vCourt.x * 4. + vEdge.x + 8.5) * 16.) * .31, 5.)) * 11.) - 5.;
        float deep = own > 0. ? floor((1. - vEdge.y) / abs(dv)) : floor(vEdge.y / abs(dv));
        if (deep < (own > 0. ? -reach : reach)) { own = -own; blend = deep == abs(reach) - 1.; }
      }
      taken = landTake >= 0. && (grown ? from : own) > 0.;
    }
  }
  if (landed) {
    int face = int(vFace), kind = (face & 7) + LAND_DEEP;
    float w = abs(du), h = abs(dv);
    vec3 plate = taken ? landPlateB : landPlate, calm = taken ? landCalmB : landCalm;
    float tufts = taken ? landTuftsB : landTufts;
    int l = int(vEdge.x / w), r = int((1. - vEdge.x) / w), b = int(vEdge.y / h), t = int((1. - vEdge.y) / h);
    ivec2 at = ivec2(gl_FragCoord.xy - vHeart);
    if ((face & 16) > 0) at.x = -at.x;
    at += ivec2(${FACE_WIDE / 2}, ${FACE_TALL / 2});
    int tone = at.x >= 0 && at.x < ${FACE_WIDE} && at.y >= 0 && at.y < ${FACE_TALL} ? landFace(ivec2(at.x, at.y + kind * ${FACE_TALL})) : ${PLAIN};
    vec3 ink = landTone(tone);
    if (plate.x > 0.) {
      int near = min(b, t), curve = float(near) < plate.x ? int(plate.x - sqrt(max(0., plate.x * plate.x - (plate.x - float(near) - .5) * (plate.x - float(near) - .5)))) : 0;
      int il = l - rough(b, 0) - curve, ir = r - rough(b, 1) - curve, it = t - rough(l, 2), ib = b - rough(l, 3), thick = int(plate.z);
      if (il < 0 || ir < 0 || it < 0 || ib < 0) {
        ink = landTone(6);
        if (calm.r >= 0.) {
          float out1 = floor(clamp(max(abs(vCourt.x), abs(vCourt.y)) * 4.6 - .9, 0., 3.)) / 3.;
          ink = mix(calm, min(l, min(r, min(b, t))) == 0 ? landTone(7) : landTone(6), out1);
        }
      } else if (ib < thick) ink = ib == thick - 1 ? landTone(0) : landTone(5);
      else if (it == 0 || ir == 0) ink = landTone(4);
      else if (il == 0) ink = landTone(1);
      else if (tone == 0 && calm.r >= 0. && max(abs(vCourt.x), abs(vCourt.y)) > .72) ink = landTone(8); // on the outer squares the glow shows in the cracks
    }
    if (tufts > .5 && rolled(b / 7, 9) > .62) { int blade = b % 7; if (l < (blade == 0 ? 2 : blade == 1 ? 4 : blade == 3 ? 5 : blade == 5 ? 3 : 1)) ink = landTone(l + blade > 4 ? 7 : 8); }
    int side = (face & 8) > 0 ? l : r;
    if (side < ${FACE_WIDE} && b < ${DECAL}) { int grown = landFace(ivec2(side, ${FACE_TALL * KINDS} + kind * ${DECAL} + b)); if (grown < ${TONES}) ink = landTone(grown); }
    if (crest < .34) ink = landTone(crest < .16 ? 7 : 4);
    if (blend) ink = landTone(6);
    diffuseColor.rgb = ink;
    if (vColor.r < .5) { if (gilt) diffuseColor.rgb = vec3(.74, .42, .11); if (bronze) diffuseColor.rgb = vec3(.33, .155, .048); }
  }
`;
