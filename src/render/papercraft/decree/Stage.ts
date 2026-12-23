import type { GameRules } from '../../../game-rules';
import { decreeOf, hasDecree } from '../../../interface/play/cast';
import { onDrama } from '../../../interface/play/drama';
import { colorOf, K, typeOf, type Move, type Position } from '../../../rules/engine';
import type { PaperBoardScene } from '../PaperBoardScene';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import { FIRE, brand, impactFire, openBurn, painting } from './Fire';
import { Caster } from './Crown';
import { FLAME, forge, ignite } from './Flame';
import { Paint } from './Paint';
import { seams, visibleScars, type Point, type Scar } from './path';

interface Cast {
  move: Move;
  name: NonNullable<ReturnType<typeof decreeOf>>;
  king?: Caster;
  routes: Point[][];
  ply: number;
  actor?: PaperPieceHandle;
  pace: number;
  time: number;
  impact?: number;
}

/** Owns only the extra scene layers. A skip and an Undo cut them on the board's own tick. */
export class Stage {
  private context?: GameRules;
  private readonly paint: Paint;
  private readonly stop: (() => void)[];
  private active?: Cast;
  private pulse?: { square: number; ms: number };
  private scars: Scar[] = [];
  private seen = false;
  private animated = false;

  constructor(private readonly scene: PaperBoardScene) {
    this.paint = new Paint(scene);
    this.stop = [
      scene.registerTick(dt => this.tick(dt*1000)),
      onDrama('moveCommitted', e => {
        if (this.animated && e.cast && hasDecree(e.cast.name) && !scene.reducedMotion && !document.hidden) {
          this.pulse = { square: e.to, ms: 0 };
          scene.requestRender();
        }
      }),
      onDrama('matchLeft', () => this.reset()),
    ];
  }

  position(context: GameRules, pos: Position) {
    this.skip();
    if (context!==this.context) {
      this.reset();
      this.context = context;
      const {hands,kings}=context.rules;
      for (const hand of hands) for (const name of hand) if (hasDecree(name)) {
        this.paint.load(FIRE); this.paint.load(painting(name));
      }
      if (kings.some(k => k && hasDecree(k.power))) {
        this.paint.load(FIRE); this.paint.load(FLAME);
      }
    }
    this.scars = visibleScars(this.scars,pos.ply);
    this.stones();
  }

  begin(before: Position, move: Move, speed: number) {
    const name=decreeOf(move);
    if (!name) return;
    const pace = speed*(this.seen ? .6 : 1);
    this.seen = this.animated = true;
    const cast: Cast = { move, name, ply: before.ply+1, actor: this.scene.getPiece(move.from), routes: [], pace, time: 0 };
    if (!this.context?.rules.hands[before.turn].length) {
      const square = before.board.findIndex(v=>typeOf(v)===K && colorOf(v)===before.turn);
      if (square>=0) {
        cast.king = new Caster(square,before.turn,FLAME,this.scene.getPiece(square));
        cast.routes = [true,false].map(across => seams(square,move.from,this.scene.flipped,across));
      }
    }
    this.active = cast;
    this.scene.requestRender();
    return {
      lead: (cast.king ? 419 : 290)*pace,
      hit: (square: number) => {
        if (this.active!==cast || cast.impact!=null) return;
        cast.impact = cast.time;
        cast.king?.restore();
        this.mark(square,cast.ply);
        this.scene.pulseTileDip(square);
        if (!move.captures.length) {
          const from=squareToWorld(move.from,this.scene.flipped), to=squareToWorld(square,this.scene.flipped);
          this.scene.kickCamera(name==='Strike' ? .52 : .28,to.x-from.x,to.z-from.z);
        }
        this.draw(cast);
      },
    };
  }

  still(before: Position, move: Move) {
    this.animated = false;
    if (decreeOf(move)) this.mark(move.to,before.ply+1);
  }

  private mark(square: number, ply: number) {
    this.scars = visibleScars(this.scars,ply).filter(s => s.square!==square);
    this.scars.push({ square,ply });
    this.stones();
  }

  private stones() {
    const p = this.paint.stone;
    p.start(this.paint.get(FIRE));
    for (const {square} of this.scars) {
      const {x,z} = squareToWorld(square,this.scene.flipped);
      const u=x/TILE_SIZE, v=-z/TILE_SIZE;
      p.plane(this.scene.getTileLift(square)/TILE_SIZE).print(2,u,v,1.19,1.17,.08,.98);
      p.print(3,u,v-.15,1.02,.72,-.19,.87);
      p.print(3,u,v+.15,-1.02,-.72,-.19,.76);
    }
    p.finish();
  }

  private draw(cast: Cast) {
    const p = this.paint, {move,actor,time,impact,king} = cast;
    p.start(p.get(FIRE),king ? p.get(king.art) : null);
    if (impact==null) {
      if (king) ignite(p,king,cast.routes,actor,move.from,move.to,time);
      else openBurn(p,actor,move.from,move.to,time,cast.name);
    } else if (move.captures.length) impactFire(p,move.from,move.to,time-impact);
    else forge(p,move.from,move.to,time-impact);
    p.finish();
  }

  private tick(ms: number) {
    // A lifted stone carries its mark. No clock request comes from the mark itself.
    if (this.scars.length) this.stones();
    if (this.pulse) {
      this.pulse.ms += ms;
      if (this.pulse.ms>=200) { this.skip(); return false; }
      this.paint.start(null);
      brand(this.paint,this.pulse.square,this.pulse.ms/200);
      this.paint.finish();
      return true;
    }
    const c = this.active;
    if (!c) return false;
    c.time += ms/c.pace;
    if (c.time > (c.impact==null ? 3000 : c.impact+625)) { this.skip(); return false; }
    this.draw(c);
    return true;
  }

  skip() {
    if (!this.active && !this.pulse) return;
    const c=this.active;
    c?.king?.restore();
    if (c && c.impact==null) this.mark(c.move.to,c.ply);
    this.active = this.pulse = undefined;
    this.paint.clear();
  }

  private reset() {
    this.skip(); this.scars = []; this.seen = this.animated = false;
    this.stones();
  }

  dispose() {
    this.active?.king?.restore();
    this.stop.forEach(stop => stop());
    this.paint.dispose();
  }
}
