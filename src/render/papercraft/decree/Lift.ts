import { Vector3 } from 'three';
import { FOOT_OFFSET_Z } from '../AnimatedPaperPiece';
import type { PaperBoardScene } from '../PaperBoardScene';
import type { Paint } from './Paint';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import { flightPath, ramp, type Launch } from './path';

type Offset = { x: number; z: number };
/** A short tug, a pause under tension, then one hard pull. */
export const drag=(t:number)=>.24*ramp(t/.27)+.76*ramp((t-.4)/.6);
const world = (o: Offset) => ({x:o.x*TILE_SIZE,z:o.z*TILE_SIZE});
type Glide<P> = (piece: P, from: number, to: number, ms: number, hop: number, short: number, bow: Offset, curve: (u: number)=>number, flank?: number) => Promise<void>;

/** Use the board's own cancellable glide. Both stones take off together and bow in
 * opposite directions: reversing the journey already reverses the normal. */
export class Lift {
  private readonly stone = new Vector3();
  private carrying = false;
  private readonly riders = new Map<PaperPieceHandle,Vector3>();
  private readonly raised = new Map<number,{ piece?: PaperPieceHandle; y: number }>();
  u = 0;
  other?: PaperPieceHandle;

  constructor(
    readonly name: Launch, readonly from: number, readonly to: number,
    private readonly scene: PaperBoardScene, private readonly pace: number, private readonly follow: () => void,
  ) {}

  carry<P extends PaperPieceHandle>(glide: Glide<P>, piece: P, other?: P) {
    const swap = this.name==='SkyLift', wind = this.name==='Flight';
    const {main,second,height}=flightPath(this.name,this.from,this.to,this.scene.flipped);
    const ms=(swap ? 658 : wind ? 635 : this.name==='Curse' ? 402 : this.name==='Darkness' ? 418 : 498)*this.pace;
    piece.square=this.to;
    const flights=[glide(piece,this.from,this.to,ms,height*TILE_SIZE,0,world(main),this.curve)];
    if (other) {
      this.carrying=true;
      this.other=other;
      other.square=this.from;
      flights.push(glide(other,this.to,this.from,ms,1.28*TILE_SIZE,0,world(second),ramp));
    }
    this.follow();
    return Promise.all(flights);
  }

  private readonly curve = (u: number) => {
    this.u=u;
    if (this.name==='Curse') return drag(u);
    if (this.name==='Darkness') return ramp((u-.31)/.38);
    return ramp(u);
  };

  /** A mild foreshortening accent at the apex keeps the piece legible over the pieces below it. */
  accent(piece?: PaperPieceHandle) {
    if (!piece) return;
    const scale=piece.hingeGroup.scale;
    // A lifted capture has a wind-up between landing and impact.
    // Give its stance back once, before it starts the swing.
    if (this.u>=1) {
      const base=this.riders.get(piece);
      if (base) { scale.copy(base); this.riders.delete(piece); }
      return;
    }
    if (!this.riders.has(piece)) this.riders.set(piece,scale.clone());
    const k=this.name==='SkyLift' ? .18 : .48;
    scale.copy(this.riders.get(piece)!).multiplyScalar(1+k*4*this.u*(1-this.u));
  }

  approach<P extends PaperPieceHandle>(glide: Glide<P>, piece: P, ms: number, short: number) {
    const {main,height}=flightPath(this.name,this.from,this.to,this.scene.flipped);
    const dx=Math.sign((this.to&7)-(this.from&7)), dz=Math.sign((this.from>>3)-(this.to>>3));
    const step=dx-8*dz;
    // A capture immediately past the blocker must not park the attacker on top of it.
    const blocked=this.scene.getPiece(this.to-step);
    const a=squareToWorld(this.from,false);
    const gap=blocked ? Math.min(short,.66) : short;
    const flank=blocked ? (Math.sign(a.x*dz-a.z*dx)||1)*.61*TILE_SIZE : 0;
    const flight=glide(piece,this.from,this.to,ms,height*TILE_SIZE,gap*TILE_SIZE,world(main),this.curve,flank);
    this.follow();
    return flight;
  }

  /** Display the actual tile instance under its rider with no mutation of its picking mesh. */
  stoneUnder(piece: PaperPieceHandle, square: number) {
    if (!this.carrying) return;
    this.stone.copy(piece.root.position);
    this.stone.z-=FOOT_OFFSET_Z;
    this.scene.carryTile(square,this.stone);
    return this.stone;
  }

  /** Raise the actual intervening tiles in turn. A blocker rides its tile straight up
   * and back, without changing its square, its animation or its selection spring. */
  wave(from: number, to: number, t: number, paint?: Paint) {
    const dx=(to&7)-(from&7), dy=(to>>3)-(from>>3), n=Math.max(Math.abs(dx),Math.abs(dy));
    for (let i=1;i<n;i++) {
      const u=i/n, sq=from+Math.round(dx*u)+8*Math.round(dy*u);
      const age=(t-u)*1.89;
      if (age<=0 || age>=1) {
        if (this.raised.has(sq)) this.lower(sq);
        continue;
      }
      const {x,z}=squareToWorld(sq,this.scene.flipped);
      if (!this.raised.has(sq)) {
        const piece=this.scene.getPiece(sq);
        this.raised.set(sq,{piece,y:piece?.hingeGroup.position.y??0});
      }
      const {piece,y}=this.raised.get(sq)!;
      const force=Math.sin(age*Math.PI);
      const rise=TILE_SIZE*(piece ? .27 : .42)*force;
      if (piece) piece.hingeGroup.position.y=y+rise/piece.root.scale.y;
      this.scene.carryTile(sq,this.stone.set(x,this.scene.getTileLift(sq)+rise,z),rise*.94);
      if (paint) {
        paint.ink.floor.tile(x,z).spot(-.17,.04,.93,.82,0x140d0d,.94*force,1,1.6);
        paint.terrain.plane(this.stone.y/TILE_SIZE).print(3,x/TILE_SIZE,-z/TILE_SIZE,1.19,1.16,sq*.62,force*.96);
      }
    }
  }

  private lower(sq: number) {
    const {piece,y}=this.raised.get(sq)!;
    if (piece) piece.hingeGroup.position.y=y;
    this.scene.carryTile(sq);
    this.raised.delete(sq);
  }

  settle() {
    for (const sq of this.raised.keys()) this.lower(sq);
    for (const [piece,scale] of this.riders) piece.hingeGroup.scale.copy(scale);
    this.riders.clear();
    if (!this.carrying) return;
    this.scene.carryTile(this.from);
    this.scene.carryTile(this.to);
    this.carrying=false;
  }
}
