import * as THREE from 'three';
import { DEFAULT_CARD_LEAN } from '../CardPose';
import { TILE_SIZE, type PaperPieceHandle } from '../types';
import type { PaperPrimitiveBuilder } from './PaperVfx';
import { Brush } from './StrikeInk';

const deep = 0x186092, blue = 0x249fd6, ice = 0x8deaff, white = 0xf3ffff;
const clamp = (v: number) => Math.max(0,Math.min(1,v));

/** Ice follows the plane of the standing card. Separate back, rim and bevels keep
 *  the middle clear even on dark pieces. No texture allocations or idle clock. */
export function frozenPrism(piece?: PaperPieceHandle): THREE.Group {
  const group = new THREE.Group(), b = new Brush(group,false,88);
  group.rotation.x = -DEFAULT_CARD_LEAN;
  const height = piece ? piece.height * piece.hingeGroup.scale.y * Math.hypot(
    Math.cos(DEFAULT_CARD_LEAN), Math.sin(DEFAULT_CARD_LEAN)*piece.root.scale.z) : TILE_SIZE;
  const h = Math.max(.72,Math.min(.98,height/TILE_SIZE))+.061;
  const corners = [
    [-.31,-.044],[-.468,.17],[-.447,h-.215],[-.23,h+.023],
    [.126,h+.088],[.474,h-.172],[.453,.143],[.241,-.076],
  ];
  b.start(new THREE.Quaternion());
  b.at(0,0,-.07*TILE_SIZE);
  b.spot(0,.47*h,.63,.77*h,0x1495df,.075,.16);
  for (let i=0;i<corners.length;i++) {
    const [a,c] = corners[i], [x,y] = corners[(i+1)%corners.length];
    const p = i===3 || i===4 || i===6, k = i%3===0 ? .64 : .81;
    const ax = a*k, ay = (c-.48*h)*.81+.48*h;
    const bx = x*.83, by = (y-.48*h)*.82+.48*h;
    b.quad(a,c,x,y,bx,by,ax,ay,p ? ice : blue,.68);
    b.quad(a,c,x,y,ax,ay,ax,ay,p ? white : deep,.72);
    // A hard outer seam with a milky ridge on its sunward edge.
    b.quad(a,c,x,y,x*.916,y*.943+.027,a*.916,c*.943+.027,white,.86,.79);
    b.streak(a,c,x-a,y-c,.016,0xd9ffff,.94);
  }
  b.at(0,0,.053*TILE_SIZE);
  // Planes reflect on opposite diagonals, like a chipped surface. Leave the eyes clear.
  b.quad(-.43,.12,.42,h-.23,.41,.11,.22,-.05,0x148fd0,.19,.74);
  b.quad(-.42,.13,.42,h-.23,.42,h-.33,-.36,.057,0xb1faff,.18,.7);
  b.streak(-.42,.13,.83,h-.36,.008,white,.63,.55);
  b.quad(-.413,h-.222,-.24,h,.094,h+.04,-.39,h-.43,blue,.37,.81);
  for (const side of [-1,1]) {
    const x = .427*side;
    b.quad(x,.13, x,h-.18, x*.71,.34, x*.46,.04,0xd6fcff,.34,.89);
    b.quad(x,.12, x*.89,.61, x*.61,.29, x*.45,.075,blue,.67,.82);
    b.quad(x,.12, x*.81,.45, x*.79,.22, x*.5,.048,white,.91,.85);
    b.streak(x*.98,h-.16,-x*.33,-.57,.022,white,.92,.63);
    b.streak(x*.92,h-.28,-x*.38,-.15,.012,white,.97,.57);
    b.streak(x*.68,h-.365,-x*.25,-.18,.009,white,.94,.7);
    b.streak(-x*.72,.24,x*.69,-.19,.019,ice,.72,.58);
  }
  b.quad(-.3,.03,-.14,.124,.18,.058,.22,-.032,ice,.58,.77);
  b.quad(-.17,h+.015,.13,h+.06,.29,h-.094,.18,h-.079,white,.52,.83);
  b.spot(.265,h-.034,.14,.14,ice,.46);
  b.streak(.123,h-.034,.252,0,.018,white,1);
  b.streak(.265,h-.18,0,.28,.024,white,1);
  b.spot(-.293,.117,.18,.19,deep,.81,1);
  for (let i=0;i<6;i++) {
    const u = Math.sin(i*Math.PI/3), v = Math.cos(i*Math.PI/3);
    b.streak(-.293,.117,u*.136,v*.136,.022,white,1,.89);
    b.streak(-.293+u*.067,.117+v*.067,u*.042+v*.043,v*.042-u*.043,.012,ice,.95);
  }
  b.finish();
  return group;
}

export function frostTimeline(id: string): boolean {
  return id==='card-freeze' || id==='king-frost' || id==='card-icewall';
}

function splinter(b: Brush, x: number, y: number, dx: number, dy: number, w: number, k: number) {
  const n = w/(Math.hypot(dx,dy)||1), a = dy*n, c = -dx*n;
  const px = x+dx*.44, py = y+dy*.44;
  b.quad(x,y,px+a,py+c,x+dx,y+dy,px-a,py-c,blue,.81*k);
  b.quad(x,y,px+a,py+c,x+dx,y+dy,px,py,white,.96*k,.82);
  b.streak(x,y,dx,dy,w*.31,ice,.84*k);
}

/** The cast crystallises around the shoulders, never across the face. */
export const frostCast: PaperPrimitiveBuilder = (track, { ink }) => {
  const { air, floor } = ink;
  let busy = false;
  return {
    update({ inst, done, since, u }) {
      const { victimFoot: p } = inst.anchors;
      if (!p) return;
      floor.tile(p.x,p.z); air.at(p.x,p.y,p.z);
      if (track.type==='bits') {
        const t = clamp(since/(track.id==='flakes' ? .74 : .48));
        busy = t<1;
        if (!busy) return;
        const count = track.count ?? 8;
        for (let i=0;i<count;i++) {
          const sign = i%2===0 ? 1 : -1, a = 2.4*i;
          const x = sign*(.35+.82*t*(1+.38*Math.cos(a))), y = .31+.32*Math.sin(a)+t*(2.5-3.18*t);
          const k = Math.min(1,(1-t)*2);
          if (track.id==='shards') splinter(air,x,y,.15*sign*k,(.27-t*.36)*k,.057*k,k);
          else {
            air.spot(x,y,.09*k,.096*k,blue,k*.64);
            air.streak(x-.052,y,.104,0,.016*k,white,k);
            air.streak(x,y-.061,0,.122,.018*k,white,k);
          }
        }
      } else if (!done && track.type==='star') {
        for (let i=0;i<10;i++) {
          const a = i*Math.PI/5, x = Math.cos(a), y = Math.sin(a), r = .51+.66*(1-u)**2;
          splinter(air,x*r,.44+y*r,-x*.18,-y*.18,.032,u);
        }
        floor.spot(0,.18,1.04,.89,blue,.67*u);
      } else if (!done && track.type==='stack') {
        const k = 1-u*u;
        for (let i=0;i<8;i++) {
          const side = i%2===0 ? 1 : -1, f=1-(1-clamp(u*3))**3;
          const x = .31+.114*Math.sin(i*3.74);
          splinter(air,side*x,.02,side*(.05+i*.048)*f,(.7+i*.073)*f,.083,k);
        }
      } else if (!done && track.type==='shock') {
        floor.spot(0,.27,1.28,.94,blue,.94*(1-u));
        floor.spot(0,.1,.73,.48,ice,.84*(1-u));
      }
    },
    busy: () => busy,
    release() { busy=false; }, dispose() {},
  };
};
