import type { MeshLambertMaterial, Texture } from 'three';
import { BOARD_HALF } from './types';

// One pool of evening light, in world space. A turning board moves through the light.
// The world position must also exist on the contact-only tier (no shadow map).
const position = /* glsl */ `
  vec4 court=vec4(transformed,1.);
  #ifdef USE_INSTANCING
    court=instanceMatrix*court;
  #endif
  vCourt=(modelMatrix*court).xz/${BOARD_HALF.toFixed(4)};
`;
// A drawn stone takes one light over its whole face. Its own tones carry the detail.
const evenly = position + /* glsl */ `
  #ifdef USE_INSTANCING
    vCourt=mix(vCourt,(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xz/${BOARD_HALF.toFixed(4)},uEven);
  #endif
`;

// A gap in the peaks throws sunlight onto the east parapet. Cool air recedes behind the centre.
// The two bowls below the near corners warm the lower edges of the pieces and the stone.
const evening = /* glsl */ `
  vec2 p=vCourt;
  float east=smoothstep(-.55,1.1,p.x);
  float ray=p.y+p.x*.44-.04;
  float beam=1.-smoothstep(.12,.74,abs(ray));
  float sun=east*(.34+.66*beam);
  float shade=smoothstep(.27,1.85,dot(p,p));
  float air=smoothstep(-.26,.94,-p.y);
  float fire=smoothstep(.46,1.,p.y)*(1.-smoothstep(.0,.62,abs(abs(p.x)-.78)));
`;
// The rail shades the edges. Burnished corners sit on the selected stone, behind the weapon and boots.
const stone = /* glsl */ `
  float cool=(1.-east)*(.35+.65*smoothstep(-.45,-.1,-p.x));
  vec3 dusk=mix(vec3(1.),vec3(.62,.86,1.18),cool);
  dusk+=sun*vec3(.54,.16,-.05);
  outgoingLight*=dusk*(.93-.39*shade);
  float wall=1.-smoothstep(.925,1.001,max(abs(p.x),abs(p.y)));
  outgoingLight*=.74+.26*wall;
  vec2 lip=1.-vMapUv;
  float ledge=1.-smoothstep(.005,.028,min(lip.x,lip.y));
  float rough=clamp(.45+normal.x*1.9,.04,1.);
  outgoingLight+=ledge*rough*mix(vec3(.06,.09,.12),vec3(.44,.24,.075),.24+.76*sun);
  outgoingLight+=vec3(.18,.068,.014)*sun*sun*(.65+rough*.4)*gSun;
  outgoingLight*=mix(vec3(.71,.76,.89),vec3(1.),gSun);
  outgoingLight*=mix(vec3(1.04,.975,.865),vec3(.79,.94,1.16),air);
  outgoingLight+=vec3(.009,.021,.046)*air*(.2+.8*gSun);
  outgoingLight+=vec3(.18,.055,.011)*fire*gSun*(.055+rough*ledge+max(.0,normal.x+.08));
  #ifdef USE_COLOR
    if (vColor.r < .5) {
      vec2 local=abs(vMapUv-.5);
      float wallDist=max(local.x,local.y);
      float top=smoothstep(.75,.93,vMapUv.y)*(1.-smoothstep(.31,.45,local.x));
      float rim=smoothstep(.28,.51,wallDist)*(1.-top);
      float corner=smoothstep(.16,.36,min(local.x,local.y));
      float gold=1.-smoothstep(.006,.023,abs(wallDist-.454));
      float gem=1.-smoothstep(.043,.06,local.x+abs(vMapUv.y-.053)*1.52);
      outgoingLight*=.87;
      outgoingLight+=(vColor.r > .3 ? vec3(.15,.079,.022) : vec3(.01,.01,.018))*(1.-rim);
      outgoingLight+=vec3(.59,.18,.024)*rim*rim*(.40+rough*.42);
      outgoingLight+=vec3(.98,.61,.18)*(gold*(.07+.93*corner)*(1.-top)+gem);
    }
  #endif
`;
// Return some of the backlight through the paper. The steeper phone key needs less
// transmission. Its projection on the court's depth axis gives the difference.
const figure = /* glsl */ `
  float backlight=abs(dot(directionalLights[0].direction,viewMatrix[2].xyz));
  outgoingLight+=diffuseColor.rgb*vec3(1.1,.79,.49)*backlight;
  outgoingLight*=mix(vec3(.91,.99,1.14),vec3(1.12,1.,.88),.22+sun*.78);
  outgoingLight*=mix(vec3(1.02,.985,.93),vec3(.82,.99,1.22),air);
  outgoingLight+=vec3(.136,.044,.01)*fire*(.11+sky)*inside;
`;
const frame = /* glsl */ `
  outgoingLight*=mix(vec3(.58,.9,1.28),vec3(1.62,1.04,.65),east);
  outgoingLight+=vec3(.39,.142,.022)*sun*sun*(.74+normal.x);
  float horizon=1.-smoothstep(.06,.48,length((p-vec2(.53,-1.16))*vec2(1.,2.)));
  outgoingLight+=vec3(.43,.14,.034)*horizon*(.67+normal.x);
`;

// Continue the cracked flagstones around the corners. The front edge shades the top of the landing.
const landing = frame + /* glsl */ `
  vec2 offset=vCourt*${BOARD_HALF.toFixed(4)}-uDais.xy;
  vec2 wall=abs(offset);
  float distanceToRim=max(wall.x,wall.y)-uDais.z;
  float along=.23+abs(fract((offset.y+.5*offset.x)*.085)-.5)*.55;
  float across=.5+offset.x*.024;
  vec2 uv=vec2(mix(along,across,step(wall.x,offset.y)),clamp(.234-.19*distanceToRim,.01,.248));
  vec4 paving=texture2D(uPaving,uv);
  vec3 wear=clamp((paving.rgb-.09)*4.+.14,.22,1.96);
  float brass=smoothstep(.065,.24,vColor.r-vColor.b);
  float front=smoothstep(.76,1.,p.y);
  float contact=smoothstep(-.036,.42+.18*front,distanceToRim);
  vec2 bowl=vec2(wall.x-.74*uDais.z,wall.y-uDais.z-1.13);
  float ember=front*max(0.,1.-dot(bowl,bowl*vec2(.21,.23)));
  outgoingLight*=mix(vec3(1.),wear,paving.a*(1.-brass));
  outgoingLight+=vec3(.52,.138,.022)*ember*ember*(.78+normal.x);
  outgoingLight*=mix(.082+.918*contact,1.,brass*.53);
`;

/** One light for each whole stone (1) or a smooth fall across it (0). */
export const evenLight = (material: MeshLambertMaterial): { value: number } => material.userData.even ??= { value: 0 };

export function sunset(material: MeshLambertMaterial, ...[surface, dais, paving]: ['figure' | 'stone' | 'frame'] | ['landing', [number, number, number], Texture]): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-sunset-' + surface;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    const common = '#include <common>\nvarying vec2 vCourt;';
    if (surface === 'stone') shader.uniforms.uEven = evenLight(material);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', common + (surface === 'stone' ? '\nuniform float uEven;' : ''))
      .replace('#include <project_vertex>', (surface === 'stone' ? evenly : position) + '\n#include <project_vertex>');
    if (dais) {
      shader.uniforms.uDais = { value: dais };
      shader.uniforms.uPaving = { value: paving };
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', common + (dais ? '\nuniform vec3 uDais;\nuniform sampler2D uPaving;' : ''))
      .replace('#include <opaque_fragment>', evening + { figure, stone, frame, landing }[surface] + '\n#include <opaque_fragment>');
  };
}
