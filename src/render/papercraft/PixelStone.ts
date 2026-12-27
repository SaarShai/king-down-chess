import * as THREE from 'three';
import { paperMaterial, type PaperTextureSet } from './lib/paperkit-3d.js';
import { Masonry, type Border } from './Stonework';
import { evening } from './Sunset';
import { landLight, landUniforms, stoneLight } from '../lands/light';
import { landSquare, ofLand, squareDrawn, squareHead } from '../lands/squares';
import { BOARD_HALF, TILE_SIZE } from './types';

type Point = [x: number, y: number, z: number];
/** Which edges a face draws: a slab seen from above, its upright side, one length of the rail, or none. */
const TOP = 0, SIDE = 1, RAIL = 2, PLAIN = 3;

const WIDE = 96, TALL = 72, KINDS = 16;
/** The faces of sixteen stones, one byte for each pixel: 0 a deep cut, 1 worn, 2 plain, 3 and 4 lit. */
function stoneFaces(): THREE.DataTexture {
  const data = new Uint8Array(WIDE * TALL * KINDS).fill(2);
  let seed = 4177;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, upTo = (n: number) => Math.floor(random() * n);
  for (let kind = 0; kind < KINDS; kind++) {
    const set = (x: number, y: number, tone: number) => { if (x >= 0 && x < WIDE && y >= 0 && y < TALL) data[((TALL - 1 - y) + kind * TALL) * WIDE + x] = tone; };
    const run = (x: number, y: number, w: number, tone: number) => { for (let i = 0; i < w; i++) set(x + i, y, tone); };
    // Worn patches are wider than tall, so they lie flat on the tilted board.
    for (let i = 0; i < 3; i++) {
      const w = 9 + upTo(12), h = 3 + upTo(3), cx = 14 + upTo(WIDE - 28), cy = 10 + upTo(TALL - 20), tone = i ? 1 : 3;
      for (let y = 0; y < h; y++) {
        const k = 1 - Math.abs((y + .5) / h * 2 - 1) ** 2 * .7, half = Math.round(w * k / 2);
        run(cx - half + upTo(3) - 1, cy + y, half * 2, tone);
      }
    }
    // Pits. The low sun lights the lip of each.
    for (let i = 0; i < 5; i++) {
      const x = 10 + upTo(WIDE - 24), y = 8 + upTo(TALL - 18), w = 2 + upTo(3);
      run(x, y, w, 0); if (w > 2) run(x + 1, y + 1, w - 1, 0);
      run(x + Number(w > 2), y + (w > 2 ? 2 : 1), w, 3);
    }
    // One crack, a single pixel wide.
    if (kind % 5 < 2) {
      const way = kind % 2 ? 1 : -1, bends = 5 + upTo(6);
      let x = way > 0 ? 8 + upTo(40) : WIDE - 10 - upTo(40), y = 10 + upTo(TALL - 28);
      for (let i = 0; i < bends; i++) {
        const w = 2 + upTo(4);
        for (let j = 0; j < w; j++, x += way) { set(x, y, 0); set(x, y + 1, 3); }
        y += random() < .72 ? 1 : 0;
        if (i === 3) for (let j = 1; j < 5; j++) set(x - way * j, y + j, 0);
      }
    }
  }
  const map = new THREE.DataTexture(data, WIDE, TALL * KINDS, THREE.RedFormat);
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return map;
}

const vertex = /* glsl */ `
  vec4 heart = vec4(mid, 1.);
  #ifdef USE_INSTANCING
    heart = instanceMatrix * heart;
    vFace = float(gl_InstanceID) + uRun;
  #else
    vFace = floor(fract(sin(dot(mid.xz, vec2(12.99, 78.23))) * 437.58) * 64.);
  #endif
  heart = modelMatrix * heart;
  vCourt = heart.xz / ${BOARD_HALF.toFixed(4)};
  heart = projectionMatrix * viewMatrix * heart;
  vHeart = floor((heart.xy / heart.w * .5 + .5) * cells);
  vKind = kind > 0. ? kind : step(normal.y, .5);
  vLip = lip;
  vEdge = uv;
`;
// Each line is a count of pixels from the edge of the face, so it keeps its width at every depth.
const drawn = /* glsl */ `
  vec2 ex = dFdx(vEdge), ey = dFdy(vEdge);
  float du = abs(ex.x) > abs(ey.x) ? ex.x : ey.x, dv = abs(ey.y) >= abs(ex.y) ? ey.y : ex.y;
  #define LEFT(n) past(vEdge.x - n*du)
  #define RIGHT(n) past(vEdge.x + n*du)
  #define DOWN(n) past(vEdge.y - n*dv)
  #define UP(n) past(vEdge.y + n*dv)
  int tone = 2;
  bool seam = false, gilt = false, bronze = false;
  if (vKind == 0. || vKind == 2.) {
    ivec2 at = ivec2(gl_FragCoord.xy - vHeart);
    int face = int(vFace);
    if ((face & 16) > 0) at.x = -at.x;
    at += ivec2(${WIDE / 2}, ${TALL / 2});
    if (at.x >= 0 && at.x < ${WIDE} && at.y >= 0 && at.y < ${TALL})
      tone = int(texelFetch(faces, ivec2(at.x, at.y + (face & 15) * ${TALL}), 0).r * 255. + .5);
  }
  if (vKind == 0.) {
    if (LEFT(2.) || DOWN(4.)) tone = 1;
    if (UP(2.) || RIGHT(2.)) tone = 3;
    if (UP(1.) || RIGHT(1.)) tone = 4;
    if (DOWN(2.)) tone = 0;
    seam = LEFT(1.) || DOWN(1.);
    #ifdef TILE
      if (vColor.r < .5) {
        gilt = !seam && (LEFT(2.) || RIGHT(1.) || UP(1.) || DOWN(2.));
        bronze = !seam && !gilt && (LEFT(3.) || RIGHT(2.) || UP(2.) || DOWN(3.));
      }
    #endif
  } else if (vKind == 1.) {
    tone = UP(1.) ? 3 : 1;
    seam = DOWN(1.);
  } else if (vKind == 2.) {
    dv = abs(dv);
    seam = LEFT(1.) || vEdge.y - 2.*dv < 0. || vEdge.y + dv > 1.;
    gilt = !seam && vEdge.y + 2.*dv > 1.;
    bronze = !seam && !gilt && (vEdge.y - 3.*dv < 0. || vEdge.y + 3.*dv > 1.);
  }
  bool lit = tone == 4 || vKind == 1. && tone == 3;
  if (lit && vLip.r > 0.) diffuseColor.rgb = vLip;
  else diffuseColor.rgb *= steps[tone];
  if (gilt) diffuseColor.rgb = vec3(.74, .42, .11);
  if (bronze) diffuseColor.rgb = vec3(.33, .155, .048);
  if (seam) diffuseColor.rgb = vec3(.006, .011, .018);
`;
// The evening light of Sunset.ts, once for each whole stone.
const lights = {
  stone: /* glsl */ `
    float cool=(1.-east)*(.35+.65*smoothstep(-.45,-.1,-p.x));
    outgoingLight*=(mix(vec3(1.),vec3(.62,.86,1.18),cool)+sun*vec3(.54,.16,-.05))*(.93-.39*shade);
    outgoingLight*=1.-.26*smoothstep(.925,1.001,max(abs(p.x),abs(p.y)));
    outgoingLight+=vec3(.15,.056,.012)*sun*sun*gSun;
    outgoingLight*=mix(vec3(.71,.76,.89),vec3(1.),gSun)*mix(vec3(1.04,.975,.865),vec3(.79,.94,1.16),air);
    outgoingLight+=vec3(.014,.004,.001)*fire*gSun;
  `,
  frame: /* glsl */ `
    outgoingLight*=mix(vec3(.62,.95,1.12),vec3(1.62,1.04,.65),east);
    outgoingLight*=1.+vec3(1.5,.6,.1)*sun*sun;
  `,
  // The jewels on the two far piers have one quiet tone: in the sun the right one looked like a button beside the menu.
  landing: /* glsl */ `
    float low=vKind==3.&&p.y<0. ? 0. : 1.;
    outgoingLight*=mix(vec3(.62,.95,1.12),vec3(1.62,1.04,.65),east*low);
    outgoingLight*=1.+vec3(1.5,.6,.1)*sun*sun*low;
    vec2 bowl=vec2(abs(p.x)-.78,p.y-1.12);
    float ember=max(0.,1.-dot(bowl,bowl*vec2(9.,11.)));
    outgoingLight*=.62+vec3(3.2,1.1,.25)*ember*ember;
  `,
};

/** How far the camera of the sun looks (paperLights: from .4 to 1.6 of its distance), in board units. */
const SUN_REACH = 1.2 * 80 * TILE_SIZE / 4;
/** The square as it was painted, colour for colour. The shade of a figure is the painter's too: three rings of the deep blue of the place, the darkest in the middle.
 * The gold rim of a chosen square and every mark above it stay those of the match. */
const painted = /* glsl */ `
  if (paintOn > .5) {
    if (vKind != 0.) discard;
    vec3 spot = paintAt * vec3(gl_FragCoord.xy, 1.);
    ivec2 dot2 = ivec2(floor(spot.xy / spot.z)), last = textureSize(paintStones, 0) - 1;
    dot2 = clamp(dot2, ivec2(0), last);
    // The board of the winner comes over it: a front with a thin edge of light.
    float ahead = paintGrow > 0. ? paintGrow - texelFetch(paintWhen, dot2, 0).r : -1.;
    vec4 ink = ahead > 0. ? texelFetch(paintStonesB, dot2, 0) : texelFetch(paintStones, dot2, 0);
    if (ink.a < .5) discard;
    if (ahead > 0. && ahead < .0274 && paintGrow < 1.) ink.rgb = paintFront * (ahead < .0129 ? 1. : .72);
    vec3 tone = gilt && vColor.r < .5 ? vec3(.875, .68, .365) : bronze && vColor.r < .5 ? vec3(.61, .43, .24) : ink.rgb;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      vec4 fall = vDirectionalShadowCoord[0], fallX = dFdx(fall), fallY = dFdy(fall);
      // The disc of a figure on a raised square also hangs over the floor below. It throws no second shade there: only the disc of this stone counts.
      float near = ${(.27 / SUN_REACH).toFixed(6)} / dot(directionalLights[0].direction, viewMatrix[1].xyz);
      #ifdef SHADOWMAP_TYPE_PCF
        bool own = texture(directionalShadowMap[0], vec3(fall.xy, fall.z - near) / fall.w) > .5;
      #else
        bool own = texture2D(directionalShadowMap[0], fall.xy / fall.w).r > fall.z / fall.w - near;
      #endif
      if (gSun < .5 && own) {
        float ring = 0.;
        for (int far = 1; far < 3; far++) {
          bool inside = true;
          for (int i = 0; i < 8; i++) {
            float turn = float(i) * .785398;
            vec4 c = fall + fallX * cos(turn) * 3.6 * float(far) + fallY * sin(turn) * 1.5 * float(far);
            c.xyz /= c.w;
            #ifdef SHADOWMAP_TYPE_PCF
              inside = inside && texture(directionalShadowMap[0], c.xyz) < .5 && texture(directionalShadowMap[0], vec3(c.xy, c.z - near)) > .5; // phones
            #else
              float caster = texture2D(directionalShadowMap[0], c.xy).r; inside = inside && caster < c.z && caster > c.z - near;
            #endif
          }
          ring += inside ? 1. : 0.;
        }
        tone = mix(vec3(.07, .086, .165), tone, ring < .5 ? .61 : ring < 1.5 ? .235 : .025);
      }
    #endif
    gl_FragColor.rgb = tone;
  }
`;

/** The two jewels are as quiet in a land, where stoneLight sets the light by the place on the board. */
const jewels = '\nif (uLand > .5 && low < .5) outgoingLight = bare * uLandPale * uLandShade * .6;';

/** The stones of the pixel board, drawn on the figures' own grid: flat tones, one-pixel lines and one
 * light for each stone. `cells` is the size of the canvas in pixels of the board. */
export class PixelStones {
  readonly cells = { value: new THREE.Vector2(1, 1) };
  readonly scale = { value: 1 };
  /** A painted board (lands/painted.ts): whether one is there, its 64 squares, and where a pixel of the ground lies in the painting. */
  readonly paint = { paintOn: { value: 0 }, paintStones: { value: null as THREE.Texture | null }, paintAt: { value: new THREE.Matrix3() },
    /** The board of the winner, when each dot becomes his, how far he is, and the colour of his element. */
    paintStonesB: { value: null as THREE.Texture | null }, paintWhen: { value: null as THREE.Texture | null }, paintGrow: { value: 0 }, paintFront: { value: new THREE.Vector3(1, 1, 1) } };
  private readonly faces = { value: stoneFaces() };
  readonly slab: THREE.BufferGeometry;
  readonly tiles: THREE.MeshLambertMaterial[];

  constructor(thickness: number) {
    this.slab = new THREE.BoxGeometry(TILE_SIZE, thickness, TILE_SIZE);
    this.slab.setAttribute('mid', new THREE.Float32BufferAttribute(Array.from({ length: 24 }, () => [0, thickness / 2, 0]).flat(), 3));
    this.tiles = ['#ab8f76', '#a98a6d', '#b0967a', '#40606f', '#3c5a6a', '#466674'].map((color, i) =>
      this.material('stone', { color, deep: i > 2, steps: i < 3 ? [.34, .74, 1, 1.18, 1.7] : [.3, .7, 1, 1.3, 2.1], run: i * 5 }));
  }

  material(light: keyof typeof lights, { color = '#ffffff', steps = [.34, .72, 1, 1.2, 1.7], run = 0, deep = false } = {}): THREE.MeshLambertMaterial {
    const m = paperMaterial({ color, vertexColors: light !== 'stone' }), compile = m.onBeforeCompile, own = ofLand && light === 'stone';
    m.shadowSide = THREE.DoubleSide;
    m.customProgramCacheKey = () => 'kd-pixel-stone-' + light + (own ? deep ? '-deep' : '-pale' : '');
    m.onBeforeCompile = (shader, renderer) => {
      compile.call(m, shader, renderer);
      Object.assign(shader.uniforms, landLight, { cells: this.cells, faces: this.faces, steps: { value: steps }, uRun: { value: run } }, ofLand && light === 'stone' ? this.paint : {});
      if (own) Object.assign(shader.uniforms, landSquare.both, deep ? landSquare.deep : landSquare.pale);
      const shared = 'varying vec2 vEdge; flat varying vec2 vCourt, vHeart; flat varying float vKind, vFace; flat varying vec3 vLip;';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${shared}\nattribute vec3 mid, lip; attribute float kind; uniform vec2 cells; uniform float uRun;`)
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + vertex);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${light === 'stone' ? '#define TILE' : ''}\n${shared}\nuniform sampler2D faces; uniform float steps[5]; ${landUniforms}\nbool past(float e) { return e < 0. || e > 1.; }${own ? `\n#define LAND_SQUARES\n#define LAND_DEEP ${deep ? 8 : 0}\n${squareHead}` : ''}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + drawn + (own ? squareDrawn : ''))
        // One hard edge for a cast shadow. An upright side is dark enough without one.
        .replace('#include <shadowmap_pars_fragment>', THREE.ShaderChunk.shadowmap_pars_fragment
          .replace('papercraftPCSS( shadowMap, shadowCoord.xy, shadowCoord.z )', 'step( shadowCoord.z, texture2D( shadowMap, shadowCoord.xy ).r )'))
        .replace(/gPaperShadow = \( directLight[^;]*;/, '$& gPaperShadow = vKind == 1. ? 1. : step(.5, gPaperShadow);')
        .replace('#include <opaque_fragment>', evening + lights[light] + stoneLight + (light === 'landing' ? jewels : '') + '\n#include <opaque_fragment>');
      if (own) shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float paintOn, paintGrow; uniform sampler2D paintStones, paintStonesB, paintWhen; uniform vec3 paintFront; uniform mat3 paintAt;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + painted);
    };
    return m;
  }

  dispose(): void {
    this.slab.dispose();
    for (const m of this.tiles) m.dispose();
    this.faces.value.dispose();
  }
}

/** Blocks that meet without a gap. Their joints are lines of the drawing. */
export class PixelMasonry extends Masonry {
  private readonly data = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], lip: [] as number[], mid: [] as number[], kind: [] as number[] };

  constructor(private readonly stones: PixelStones, private readonly light: 'frame' | 'landing') { super(); }

  /** One flat quad, anticlockwise. `span` gives the edges it owns; a face inside a longer stone owns fewer. */
  quad(points: Point[], normal: Point, mid: Point, body: THREE.Color, kind = 0, lip?: THREE.Color, span = [0, 0, 1, 0, 1, 1, 0, 1]): void {
    const { data } = this;
    for (const i of points.length > 3 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) {
      data.position.push(...points[i]); data.normal.push(...normal); data.mid.push(...mid);
      data.uv.push(span[2 * i], span[2 * i + 1]);
      data.color.push(body.r, body.g, body.b); data.lip.push(lip?.r ?? 0, lip?.g ?? 0, lip?.b ?? 0); data.kind.push(kind);
    }
  }

  override block(x: number, y: number, z: number, w: number, h: number, d: number, body: string, _bevel?: number, lip?: string): void {
    if (d < .1) return;                                       // a moulding thinner than a pixel
    const c = new THREE.Color(body), dark = c.clone().multiplyScalar(.6), rim = lip ? new THREE.Color(lip) : undefined, mid: Point = [x, y, z];
    const l = x - w / 2 - .017, r = x + w / 2 + .017, b = z + d / 2 + .017, t = z - d / 2 - .017, low = y - h;
    this.quad([[l, y, b], [r, y, b], [r, y, t], [l, y, t]], [0, 1, 0], mid, c, TOP, rim);
    this.quad([[l, low, b], [r, low, b], [r, y, b], [l, y, b]], [0, 0, 1], mid, dark, SIDE, rim);
    this.quad([[l, low, t], [l, low, b], [l, y, b], [l, y, t]], [-1, 0, 0], mid, dark, SIDE);
    this.quad([[r, low, b], [r, low, t], [r, y, t], [r, y, b]], [1, 0, 0], mid, dark, SIDE);
  }

  override stud(x: number, y: number, z: number, w: number, d: number): void {
    if (w < .2) return;
    const top: Point = [x, y + .02, z], sides: Point[] = [[x, y + .02, z + d], [x + w, y + .02, z], [x, y + .02, z - d], [x - w, y + .02, z]];
    // Four facets, each one tone. The low sun is on the right.
    ['#c08543', '#ffe08a', '#f3c368', '#724633'].forEach((tone, i) =>
      this.quad([sides[i], sides[(i + 1) % 4], top], [0, 1, 0], top, new THREE.Color(tone), PLAIN, undefined, [.5, .5, .5, .5, .5, .5]));
  }

  /** One closed ring round the board in lengths of a square, from the half size `a` to `b`, with its outer wall. */
  ring(a: number, b: number, offset: number, y: number, drop: number, body: string, light = RAIL): void {
    const c = new THREE.Color(body), dark = c.clone().multiplyScalar(.5), mark = [0, 0, 1, 0, 1, 1, 0, 1];
    // The rail is wider on its two lettered sides, so its outer square sits off the centre.
    for (let side = 0; side < 4; side++) {
      const turn = side * Math.PI / 2, cos = Math.round(Math.cos(turn)), sin = Math.round(Math.sin(turn));
      const at = (along: number, out: number, up = y): Point => [along * cos + out * sin, up, out * cos - along * sin];
      // Outer edge on this side, and where the two corners of the outer square lie along it.
      const far = b + (sin * -offset + cos * offset), slip = cos * -offset - sin * offset, normal = at(0, 1, 0);
      const joints = Array.from({ length: 9 }, (_, i) => (i - 4) * TILE_SIZE);
      joints[0] = -a; joints[8] = a;
      for (let i = 0; i < 8; i++) {
        const [l, r] = [joints[i], joints[i + 1]], mid = at((l + r) / 2, (a + far) / 2);
        this.quad([at(l, far), at(r, far), at(r, a), at(l, a)], [0, 1, 0], mid, c, light, undefined, [0, 1, 1, 1, 1, 0, 0, 0]);
        this.quad([at(l, far, y - drop), at(r, far, y - drop), at(r, far), at(l, far)], normal, mid, dark, SIDE, undefined, mark);
      }
      for (const s of [-1, 1]) {
        const corner = at(slip + s * b, far), edge = at(s * a, far), inner = at(s * a, a), mid = at((slip + s * b + s * a) / 2, (a + far) / 2);
        this.quad(s < 0 ? [corner, edge, inner] : [edge, corner, inner], [0, 1, 0], mid, c, light, undefined, [.5, 1, .5, 1, .5, 0]);
        const p = [at(slip + s * b, far, y - drop), at(s * a, far, y - drop), edge, corner];
        this.quad(s < 0 ? p : [p[1], p[0], p[3], p[2]], normal, mid, dark, SIDE, undefined, [.5, 0, .5, 0, .5, 1, .5, 1]);
      }
    }
  }

  override mesh(_paper: PaperTextureSet | null, name: string, _base?: Border): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    for (const [key, values] of Object.entries(this.data)) geometry.setAttribute(key, new THREE.Float32BufferAttribute(values, key === 'uv' ? 2 : key === 'kind' ? 1 : 3));
    const mesh = new THREE.Mesh(geometry, this.stones.material(this.light));
    mesh.receiveShadow = true;
    mesh.castShadow = this.light === 'frame';
    mesh.name = name;
    mesh.raycast = () => {};
    return mesh;
  }
}
