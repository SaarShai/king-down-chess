import type { PaperPieceHandle } from '../types';
import type { Paint } from './Paint';
import { mantleCentre, ramp, type Point } from './path';

/** A new painted stance replaces the standee over its own feet. Picks keep using its real square. */
export class Caster {
  private masked = false;

  constructor(
    readonly square: number,
    readonly side: number,
    readonly art: string,
    private readonly piece?: PaperPieceHandle,
  ) {}

  show(p: Paint, target: Point, ms: number, open: boolean, scale = 1, landing?: Point, blade = false, reach?: number) {
    const { x: px, y: py, z: pz } = this.piece?.root.position ?? {x:0,y:0,z:0};
    const at = p.project(this.piece ? p.point(px,py,pz) : p.at(this.square));
    const shadow = this.art==='/ui/decree/shadow.webp';
    let sign = Math.sign(target.x-at.x) || (this.side ? -1 : 1);
    const rise = ramp(ms/192), release = ramp((ms-147)/110), out = ramp((ms-486)/212);
    const light = 1-out;
    const amount = rise*light;
    const painted = !!p.get(this.art);
    const far = landing ? ramp((at.y-1.16)/1.36) : 0;
    const size = painted ? 1.04+(1.27+release*.95)*amount*scale*(1-.17*far) : 1.04;
    // On the far rank the crown has very little headroom. Let the mantle spread inwards.
    const room = 4.21-size*(shadow ? .64 : .46);
    const dx = Math.max(-room, Math.min(room,at.x))-at.x;
    // Make room for the piece receiving the order, even if it stands beside the king.
    const space = Math.abs(at.x-target.x);
    const offset = Math.max(0,1.76-space)*ramp((target.y-at.y+1.05)/.94)*ramp((3.13-target.y+at.y)/.85);
    const centre = blade ? { x:at.x-sign*size*(open ? .26 : .15), y:at.y } : at;
    const delta = landing ? mantleCentre(centre,target,landing,reach,shadow ? 1.94 : 2.72)-at.x : dx-sign*offset*.83;
    if (shadow) sign=Math.sign(target.x-at.x-delta) || sign;
    const x = at.x+Math.max(-room-at.x,Math.min(room-at.x,delta))*amount;
    const foot = at.y-Math.max(0,at.y+size-4.58+.57*far)*amount;
    const chest = { x:x-sign*.02*size, y:foot+(open ? .64 : .59)*size };
    if (painted && light>.014) {
      if (!this.masked && this.piece?.hingeGroup.visible) {
        this.piece.hingeGroup.visible = false;
        this.masked = true;
      }
      const cell = this.side*2+(open?1:0);
      const centre = foot+(this.side ? .458 : .471)*size;
      // His outstretched glove makes the second Shadow stance wider than half the sheet.
      if (shadow) {
        const span=open ? .594 : .394;
        p.portrait.print(cell,x-sign*size*(open ? .059 : .091),centre,sign*size*span/.494,size,0,1,open ? -.1 : 0,span);
      } else p.portrait.print(cell,x,centre,sign*size,size,0,1,blade ? -.055 : 0);
    } else this.restore();
    return { at, x, foot, chest, size, sign, amount, light };
  }

  restore() {
    if (this.masked && this.piece) this.piece.hingeGroup.visible = true;
    this.masked = false;
  }
}
