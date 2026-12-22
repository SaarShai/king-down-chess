import type { MeshLambertMaterial } from 'three';
import { BOARD_HALF } from './types';

// One pool of evening light, in world space. A turning board moves through the light.
// The world position must also exist on the contact-only tier (no shadow map).
const position = /* glsl */ `
  vec4 court = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    court = instanceMatrix * court;
  #endif
  vCourt = (modelMatrix * court).xz / ${BOARD_HALF.toFixed(4)};
`;

const evening = /* glsl */ `
  // A window of raking sunlight between the peaks, with the brightest spot at the east parapet.
  vec2 p = vCourt;
  float east = smoothstep(-0.55, 1.1, p.x);
  float ray = p.y + p.x * 0.44 - 0.04;
  float beam = 1.0 - smoothstep(0.12, 0.74, abs(ray));
  float sun = east * (0.34 + 0.66 * beam);
  float shade = smoothstep(0.27, 1.85, dot(p,p));
`;
const stone = /* glsl */ `
  float cool = (1. - east) * (.35 + .65 * smoothstep(-.45, -.1, -p.x));
  vec3 dusk = mix(vec3(1.), vec3(.62, .86, 1.18), cool);
  dusk += sun * vec3(.54, .16, -.05);
  outgoingLight *= dusk * (0.93 - 0.39 * shade);
  // Occlusion at the edge of the playing field. Key light catches only the chipped east and far lips.
  float wall = 1.0 - smoothstep(.925, 1.001, max(abs(p.x), abs(p.y)));
  outgoingLight *= .74 + .26 * wall;
  vec2 lip = 1.0 - vMapUv;
  float ledge = 1. - smoothstep(.005, .028, min(lip.x, lip.y));
  float rough = clamp(.45 + normal.x * 1.9, .04, 1.);
  outgoingLight += ledge * rough * mix(vec3(.06,.09,.12),vec3(.44,.24,.075),.24 + .76 * sun);
  outgoingLight += vec3(.18,.068,.014) * sun * sun * (.65 + rough * .4);
  #ifdef USE_COLOR
    if (vColor.r < .5) {
      // Burnished corners follow the actual stone, behind the weapon and the boots.
      vec2 local = abs(vMapUv - .5);
      float wallDist = max(local.x,local.y);
      float top = smoothstep(.75,.93,vMapUv.y) * (1. - smoothstep(.31,.45,local.x));
      float rim = smoothstep(.28, .51, wallDist) * (1. - top);
      float corner = smoothstep(.16,.36,min(local.x,local.y));
      float gold = 1. - smoothstep(.006,.023,abs(wallDist - .454));
      float gem = 1. - smoothstep(.043,.06,local.x + abs(vMapUv.y - .053) * 1.52);
      outgoingLight *= .87;
      outgoingLight += (vColor.r > .3 ? vec3(.15,.079,.022) : vec3(.01,.01,.018)) * (1. - rim);
      outgoingLight += vec3(.59,.18,.024) * rim * rim * (.40 + rough * .42);
      outgoingLight += vec3(.98,.61,.18) * (gold * (.07 + .93 * corner) * (1. - top) + gem);
    }
  #endif
`;
const figure = /* glsl */ `
  // The area of the painting stays close to its portrait colour. The silhouette takes most of the key.
  outgoingLight *= mix(vec3(.91, .99, 1.14), vec3(1.12, 1.0, .88), .22 + sun * .78);
`;
const frame = /* glsl */ `
  outgoingLight *= mix(vec3(.58,.9,1.28),vec3(1.62,1.04,.65),east);
  outgoingLight += vec3(.39,.142,.022) * sun * sun * (.74 + normal.x);
  float horizon = 1. - smoothstep(.06,.48, length((p - vec2(.53,-1.16)) * vec2(1.,2.)));
  outgoingLight += vec3(.43,.14,.034) * horizon * (.67 + normal.x);
`;

const landing = frame + /* glsl */ `
  vec2 wall = abs(vCourt * ${BOARD_HALF.toFixed(4)} - uDais.xy);
  float distanceToRim = max(wall.x, wall.y) - uDais.z;
  outgoingLight *= .22 + .78 * smoothstep(-.08,.48,distanceToRim);
`;

export function sunset(material: MeshLambertMaterial, ...[surface, dais]: ['figure' | 'stone' | 'frame'] | ['landing', [number, number, number]]): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-sunset-' + surface;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    const common = '#include <common>\nvarying vec2 vCourt;';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', common)
      .replace('#include <project_vertex>', position + '\n#include <project_vertex>');
    if (dais) shader.uniforms.uDais = { value: dais };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', common + (dais ? '\nuniform vec3 uDais;' : ''))
      .replace('#include <opaque_fragment>', evening + { figure, stone, frame, landing }[surface] + '\n#include <opaque_fragment>');
  };
}
