import type { GameRules } from '../../../game-rules';
import { decreeOf, hasDecree } from '../../../interface/play/cast';
import { onDrama } from '../../../interface/play/drama';
import { colorOf, K, P, typeOf, type Move, type Position } from '../../../rules/engine';
import type { PaperBoardScene } from '../PaperBoardScene';
import { warmCaptureMasks } from '../PaperCombat';
import type { BoardState } from '../../effects/states';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import { FIRE, brand, impactFire, openBurn, painting } from './Fire';
import { fireStarter, SPARK } from './FireStarter';
import { GLASS, reflect } from './Mirror';
import { Caster } from './Crown';
import { FLAME, forge, ignite } from './Flame';
import { FROST, RIME, freeze, shell } from './Frost';
import { ECHO, borrow, lend, prepareLenders, type Loan } from './Borrow';
import { PEARL, SPIRIT, bless, blessing, shelter, shields, type Blessing } from './Spirit';
import { GLOOM, SHADOW, shadowOf, eclipse } from './Shadow';
import { DAWN, prepareLost, returning, restore, reveal, type Return } from './Return';
import { SNARE, bind } from './Curse';
import { HERALD, planted, relay, rally } from './Rally';
import { choice, hatch, shells } from './Morph';
import { DRUM, March, earthMove, march } from './March';
import { DROP, FAULT, Quake, rupture } from './Quake';
import { BASTION, KINDLE, garrison, kindle, wall } from './Firewall';
import { LANCE, plough, ride } from './Lance';
import { Lift } from './Lift';
import { GALE, RIDGE, sky, ridge, landing } from './Soar';
import { Paint } from './Paint';
import { ramp, seams, visibleScars, type Point, type Scar } from './path';

interface Cast {
  move: Move;
  target: number;
  name: NonNullable<ReturnType<typeof decreeOf>>;
  art: string;
  king?: Caster;
  lift?: Lift;
  loan?: Loan;
  blessing?: Blessing;
  returning?: Return;
  first?: number;
  march?: March;
  quake?: Quake;
  army?: ReturnType<typeof garrison>;
  routes: Point[][];
  ply: number;
  actor?: PaperPieceHandle;
  pace: number;
  time: number;
  impact?: number;
}

function atlas(name: string, card: boolean) {
  if (name==='March') return DRUM;
  if (name==='Curse') return SNARE;
  if (name==='Rally' || name==='MorphP') return HERALD;
  if (name==='EarthQuake') return FAULT;
  if (name==='Firewall') return BASTION;
  if (name==='Sacrifice' || name==='Salvation') return DAWN;
  if (name==='DeathTouch' || name==='Darkness') return GLOOM;
  if (name==='HolyLight' || name==='Mercy') return PEARL;
  if (name==='Mimic' || name==='Control') return ECHO;
  if (name==='Freeze' || name==='IceWall') return RIME;
  if (name==='Flight' || name==='SkyLift') return GALE;
  if (name==='Leap' || name==='Vault') return RIDGE;
  return name==='Strike' && card ? LANCE : FIRE;
}

function mantle(art: string) {
  if (art===GLOOM) return SHADOW;
  if (art===PEARL) return SPIRIT;
  if (art===RIME) return FROST;
  return art===GALE || art===DAWN ? '/ui/decree/stratus.webp' : art===RIDGE || art===DRUM ? '/ui/decree/mud.webp' : FLAME;
}

/** Lead into the normal impact clock, in milliseconds at full speed. */
function gesture(c: Cast) {
  if (c.march) return 0;
  if (c.name==='FireStarter') return SPARK;
  if (c.name==='Curse') return 459;
  if (c.name==='MorphP') return 349;
  if (c.name==='Rally') return c.first==null ? 323 : 246;
  if (c.quake) return DROP;
  if (c.army) return KINDLE;
  if (c.returning) return c.returning.fold ? 386 : 907;
  if (c.art===GLOOM) return c.name==='DeathTouch' ? 367 : 437;
  if (c.blessing) return 452;
  if (c.art===ECHO) return c.move.captures.length ? 398 : 504;
  if (c.art===RIME) return c.king ? 585 : 435;
  if (c.king) return 419;
  if (c.lift) return 349;
  return c.art===LANCE ? 354 : 290;
}

/** Owns only the extra scene layers. A skip and an Undo cut them on the board's own tick. */
export class Stage {
  private context?: GameRules;
  private readonly paint: Paint;
  private readonly stop: (() => void)[];
  private stopDrawing: () => void;
  private active?: Cast;
  private pulse?: { square: number; ms: number; art: string; control: boolean };
  private scars: Scar[] = [];
  private frost: BoardState[] = [];
  private guarded: BoardState[] = [];
  private standard?: number;
  private sheltered: BoardState[] = [];
  private passive?: Pick<Move,'from'|'to'> & {name:string; target:number};
  private seen = false;
  private readonly shown = new WeakSet<Move>();
  private animated = false;
  private recalls = false;

  constructor(private readonly scene: PaperBoardScene, private readonly guardReady?: () => void) {
    this.paint = new Paint(scene);
    this.stopDrawing = scene.registerTick(dt => this.tick(dt*1000));
    this.stop = [
      onDrama('moveCommitted', e => {
        const last=this.passive;
        const name=e.cast?.name ?? (last && e.from===last.from && e.to===last.to ? last.name : undefined);
        if (this.animated && name && name!=='Darkness' && name!=='March' && hasDecree(name) && !scene.reducedMotion && !document.hidden) {
          this.pulse = { square: last?.target ?? e.to, ms: 0, art: atlas(name,true), control: name==='Control' };
          this.passive=undefined;
          scene.requestRender();
        }
      }),
      onDrama('undo',()=>{this.passive=undefined;}),
      onDrama('matchLeft', () => this.reset()),
    ];
  }

  position(context: GameRules, pos: Position) {
    this.skip();
    const {hands,kings}=context.rules;
    // The portraits follow the pieces on the board and in the reserve.
    const portraits=()=>{
      if (this.recalls) prepareLost(this.paint,pos);
      if (hands.some(hand=>hand.some(card=>card==='Mimic' || card==='Control'))) prepareLenders(this.paint,pos);
    };
    if (context===this.context) portraits();
    else {
      this.reset();
      this.context = context;
      // Direct casts pick an occupied square without a preceding piece selection.
      // Read one resting silhouette per design on idle slices, with no recoil or draws.
      if (this.scene.isPhone && (hands.some(hand=>hand.length) || kings.some(k=>k?.power==='Freeze'||k?.power==='IceWall'))) {
        const poses=new Map<number,number>();
        pos.board.forEach((code,sq)=>{ if (code) poses.set(code,sq); });
        warmCaptureMasks([...poses.values()], sq=>{
          const piece=this.scene.getPiece(sq);
          if (piece && 'prepareMask' in piece && typeof piece.prepareMask==='function') {
            return {prepareMask:piece.prepareMask.bind(piece)};
          }
        }, ()=>!document.hidden && this.context===context && !this.active && !this.scene.pixels);
      }
      this.recalls=hands.some(hand=>hand.some(id=>id==='Sacrifice'||id==='Salvation')) || kings.some(k=>k?.power==='Sacrifice');
      this.paint.match(()=>{
        for (const hand of hands) for (const name of hand) {
          if (name==='MirrorB' || name==='Mirror') this.paint.load(painting('MirrorB'));
          if (!hasDecree(name)) continue;
          const art=atlas(name,true);
          this.paint.load(art,art===BASTION ? this.guardReady : undefined);
          this.paint.load(painting(name));
          if (name==='MorphP') shells(this.paint);
        }
        for (const k of kings) if (k && hasDecree(k.power)) {
          const art=atlas(k.power,false);
          this.paint.load(art); this.paint.load(mantle(art));
        }
        portraits();
      });
    }
    this.standard=pos.rage===3 ? pos.haste : undefined;
    this.paint.standard.hide();
    this.scars = visibleScars(this.scars,pos.ply);
    this.stones();
  }

  get acting() { return !!this.active; }

  // Both flag bearers use the real stride, including the turn in and turn out.
  get walkPace() { return this.active?.name==='Rally' ? this.active.pace*.55 : undefined; }

  private material(name: string, before: Position) {
    return atlas(name,!!this.context?.rules.hands[before.turn].length);
  }

  states(list: BoardState[]) {
    this.sheltered=list.filter(shelter);
    if (this.sheltered.length) this.paint.load(PEARL);
    else this.paint.seals.hide();
    this.frost=list.filter(s => s.kind==='freeze' || s.kind==='ward');
    if (this.frost.length) this.paint.load(RIME);
    else this.paint.frost.hide();
    this.guarded=list.filter(s=>s.kind==='firewall');
    if (this.guarded.length && !this.paint.get(BASTION)) {
      this.paint.load(BASTION,this.guardReady);
      this.guarded=[];
    }
    if (!this.guarded.length) { this.paint.guard.hide(); return list; }
    return list.filter(s=>s.kind!=='firewall');
  }

  begin(before: Position, move: Move, speed: number) {
    this.clearLoans();
    this.standard=move.power==='rally' && !move.pass ? move.to : undefined;
    this.paint.standard.hide();
    if (this.recalls && (move.captures.length || move.selfRemove || move.power==='salvation' || move.power==='sacrifice')) {
      prepareLost(this.paint,before,move);
    }
    const gift=blessing(this.context,before,move);
    const shadow=shadowOf(this.context,before,move);
    const first=relay(before,move);
    const earth=earthMove(this.context,before,move);
    const name=decreeOf(move) ?? (first!=null ? 'Rally' : gift?.name ?? shadow?.name ?? earth);
    const target=shadow?.target ?? move.to;
    this.passive=name && (gift || shadow) ? {name,from:move.from,to:move.to,target} : undefined;
    if (!name) return;
    this.skip();
    // Manual Replay plays the same history entry. Give it the full opening again.
    const quietPawn=name==='Darkness' && !move.captures.length && !move.promo && typeOf(before.board[move.from])===P;
    const pace = speed*(this.seen && !this.shown.has(move) ? .6 : 1)*(quietPawn ? .81 : 1);
    this.shown.add(move);
    this.seen = this.animated = true;
    const art=this.material(name,before);
    const cast: Cast = { move, name, art, target, ply: before.ply+1, actor: this.scene.getPiece(move.from), routes: [], pace, time: move.via ? -GLASS : 0 };
    if (art===ECHO) cast.loan=borrow(this.context,before,move);
    if (art===DAWN) cast.returning=returning(before,move);
    if (name==='MorphP') cast.returning=choice(before,move);
    cast.first=first;
    if (art===DRUM) {
      this.scene.setTileLift(null);
      cast.march=new March();
    }
    if (art===FAULT) cast.quake=new Quake(this.scene,move);
    if (art===BASTION) cast.army=garrison(before,move.from);
    cast.blessing=gift;
    // Read the position after glide has placed the rider on this frame.
    const follow = () => {
      this.stopDrawing();
      this.stopDrawing = this.scene.registerTick(dt => this.tick(dt*1000));
    };
    if (name==='Curse' || name==='Flight' || name==='SkyLift' || name==='Leap' || name==='Vault' || (name==='Mercy' && gift?.hop)
      || (name==='Darkness' && !move.captures.length && !move.promo)) {
      cast.lift = new Lift(name,move.from,move.to,this.scene,pace,follow);
    }
    if (earth || gift || shadow || !this.context?.rules.hands[before.turn].length) {
      const square = before.board.findIndex(v=>typeOf(v)===K && colorOf(v)===before.turn);
      if (square>=0) {
        cast.king = new Caster(square,before.turn,mantle(art),this.scene.getPiece(square));
        if (art===FIRE || art===RIME) cast.routes = [true,false].map(across => seams(square,move.from,this.scene.flipped,across));
      }
    }
    this.active = cast;
    this.scene.requestRender();
    return {
      lead: (gesture(cast)-cast.time)*pace,
      pace,
      fixed: name==='DeathTouch',
      // Begin the standing prism during the crest so it grows straight out of the advancing ice.
      hold: art===RIME ? 55*pace : cast.army ? 511*pace : undefined,
      lift: cast.lift,
      quake: cast.quake,
      stride: cast.march ? (ms:number, position:()=>number|undefined) => {
        cast.march?.stride(cast.time,ms/pace,position);
        follow();
      } : undefined,
      hit: (square: number) => {
        if (this.active!==cast || cast.impact!=null) return;
        cast.impact = cast.time;
        cast.king?.restore();
        cast.lift?.settle();
        this.mark(cast.loan ? move.to : square,cast.ply,cast.art,move,name==='SkyLift',cast.loan,cast.first);
        if (cast.march || (name==='Darkness' && cast.lift)) { this.skip(); return; }
        this.scene.pulseTileDip(square);
        if (!move.captures.length) {
          const from=squareToWorld(move.from,this.scene.flipped), to=squareToWorld(square,this.scene.flipped);
          this.scene.kickCamera(cast.quake ? .96 : art===RIDGE ? .79 : name==='Strike' ? .52 : .28,to.x-from.x,to.z-from.z);
        }
        this.draw(cast);
      },
    };
  }

  still(before: Position, move: Move) {
    this.clearLoans();
    this.standard=move.power==='rally' && !move.pass ? move.to : undefined;
    this.paint.standard.hide();
    this.animated = false;
    const shadow=shadowOf(this.context,before,move);
    const first=relay(before,move);
    const name=decreeOf(move) ?? (first!=null ? 'Rally' : shadow?.name ?? earthMove(this.context,before,move));
    if (name) this.mark(shadow?.target ?? move.to,before.ply+1,this.material(name,before),move,name==='SkyLift',borrow(this.context,before,move),first);
  }

  /** The two linked stones describe one move, never a lasting ability of either figure. */
  private clearLoans() {
    if (!this.scars.some(s=>s.art===ECHO)) return;
    this.scars=this.scars.filter(s=>s.art!==ECHO);
    this.stones();
  }

  private mark(square: number, ply: number, art: string, move: Move, pair: boolean, loan?: Loan, first?: number) {
    if (art===RIME || art===PEARL || art===BASTION) return;
    if (art===ECHO && !loan) return;
    this.scars = visibleScars(this.scars,ply).filter(s => s.ply!==ply);
    this.scars.push({ square,ply,art,from:first ?? loan?.square ?? move.from,pair:pair || !!loan || first!=null,
      standard:art===HERALD && move.power!=='morphp',control:loan?.control,pushes:move.pushes });
    this.stones();
  }

  private stones() {
    this.paint.stones.forEach((p,i) => {
      const mark=this.scars[i];
      if (!mark) { p.hide(); return; }
      const reply=this.scars[i+1];
      const covered=(s:number) => reply?.square===s || (reply?.pair && reply.from===s);
      if (!mark.pair && covered(mark.square)) { p.hide(); return; }
      const {square,art,from}=mark;
      p.start(this.paint.get(art??FIRE));
      const {x,z} = squareToWorld(square,this.scene.flipped);
      const u=x/TILE_SIZE, v=-z/TILE_SIZE;
      p.plane(this.scene.getTileLift(square)/TILE_SIZE);
      if (art===DRUM) {
        for (const side of [-1,1]) p.print(3,u+side*.25,v-.19,side*.65,.47,-side*.18,.78);
      } else if (art===SNARE) {
        p.print(2,u,v-.11,1.06,.81,.26,.88);
        p.print(3,u,v-.32,.69,.4,0,.92);
      } else if (art===HERALD) {
        if (mark.standard) {
          if (!covered(square)) p.print(3,u,v-.26,.74,.86,-1.28,.96);
          if (mark.pair && from!=null && !covered(from)) {
            const origin=squareToWorld(from,this.scene.flipped);
            p.plane(this.scene.getTileLift(from)/TILE_SIZE)
              .print(3,origin.x/TILE_SIZE,-origin.z/TILE_SIZE-.21,.74,.86,-1.28,.96);
          }
        } else for (const side of [-1,1]) p.print(1,u+.32*side,v-.24,.29,.31,side*1.41,.95);
      } else if (art===FAULT) {
        rupture(this.scene,p,square,mark.pushes ?? []);
      } else if (art===ECHO && from!=null) {
        // Paired seals for the lender and borrower, also visible with motion off.
        const origin=squareToWorld(from,this.scene.flipped);
        const cell=mark.control ? 3 : 2;
        const donor={x:origin.x/TILE_SIZE,y:-origin.z/TILE_SIZE};
        if (!covered(square) && !covered(from)) p.jet(donor,{x:u,y:v},.19,0,1,.156,.84,mark.control ? 1 : 0);
        if (!covered(square)) p.print(cell,u,v-.11,1.08,.94,0,.83);
        if (!covered(from)) p.plane(this.scene.getTileLift(from)/TILE_SIZE)
          .print(cell,donor.x,donor.y-.11,1.08,.94,0,.92);
      } else if (art===DAWN) {
        p.print(2,u,v,1.06,1.03,0,.85);
      } else if (art===GLOOM) {
        p.print(3,u,v-.04,1.16,1.12,-.36,.84);
      } else if (art===RIDGE) {
        p.print(3,u,v,1.38,1.35,.04,.98);
        p.print(1,u,v,1.81,1.44,-.56,.38);
      } else if (art===GALE) {
        if (!covered(square)) {
          p.print(3,u+.34,v-.27,.71,.65,-1.11,.98);
          p.print(3,u-.4,v+.14,-.45,.45,-.66,.93);
        }
        if (mark.pair && from!=null && !covered(from)) {
          const a=squareToWorld(from,this.scene.flipped);
          p.plane(this.scene.getTileLift(from)/TILE_SIZE);
          p.print(3,a.x/TILE_SIZE-.32,-a.z/TILE_SIZE-.29,-.74,.64,1.01,.98);
        }
      } else if (art===LANCE && from!=null) {
        const origin=squareToWorld(from,this.scene.flipped);
        const heading=Math.atan2(origin.z-z,x-origin.x);
        p.print(3,u+.31*Math.sin(heading),v-.31*Math.cos(heading),1.46,1.23,heading-.1,.97);
      } else {
        p.print(2,u,v,1.19,1.17,.08,.98);
        p.print(3,u,v-.15,1.02,.72,-.19,.87);
        p.print(3,u,v+.15,-1.02,-.72,-.19,.76);
      }
      p.finish();
    });
  }

  private draw(cast: Cast) {
    const p = this.paint, {move,actor,time,impact,king} = cast;
    p.start(p.get(cast.art),king ? p.get(king.art) : null);
    if (time<0) {
      reflect(p,move.from,move.to,cast.name,time+GLASS);
    } else if (cast.name==='FireStarter') {
      fireStarter(p,actor,move.from,move.to,time,impact);
    } else if (cast.march) {
      march(p,king,cast.march,actor,move,time);
    } else if (cast.art===SNARE) {
      bind(p,actor,move.from,move.to,time,impact);
    } else if (cast.name==='Rally') {
      rally(p,actor,move,cast.first,time,impact);
    } else if (cast.name==='MorphP' && cast.returning) {
      hatch(p,cast.returning,move.to,time,impact);
    } else if (cast.army) {
      kindle(p,move.from,cast.army,time,impact);
    } else if (cast.quake) {
      cast.quake.draw(p,time,impact);
    } else if (cast.returning) {
      restore(p,king,cast.returning,move.to,time,impact);
    } else if (cast.art===GLOOM && king) {
      eclipse(p,king,move.from,cast.target,cast.name==='DeathTouch',time,impact,cast.lift?.u,!!cast.lift && move.from!==king.square);
    } else if (cast.blessing && king) {
      bless(p,king,cast.blessing,actor,move.to,time,impact);
    } else if (cast.art===ECHO) {
      lend(p,cast.loan,actor,move,time,impact);
    } else if (cast.art===RIME) {
      freeze(p,king,cast.routes,move.to,cast.name==='IceWall',time,impact);
    } else if (cast.lift) {
      if (impact!=null) landing(p,cast.lift,time-impact);
      else if (cast.art===GALE) sky(p,cast.lift,actor,king,time);
      else ridge(p,cast.lift,actor,king,time);
    } else if (cast.art===LANCE) {
      if (impact==null) ride(p,actor,move.from,move.to,time);
      else plough(p,move.from,move.to,time-impact);
    } else if (impact==null) {
      if (king) ignite(p,king,cast.routes,actor,move.from,move.to,time);
      else openBurn(p,actor,move.from,move.to,time,cast.name);
    } else if (move.captures.length) impactFire(p,move.from,move.to,time-impact);
    else forge(p,move.from,move.to,time-impact);
    // Keep the reflection over the first frames of the copied painting as it opens.
    if (move.via && time>=0 && time<120 && !cast.loan) reflect(p,move.from,move.to,cast.name,time+GLASS);
    p.finish();
  }

  private tick(ms: number) {
    // A lifted stone carries its mark. No clock request comes from the mark itself.
    if (this.scars.length) this.stones();
    if (this.frost.length) shell(this.paint,this.frost);
    if (this.guarded.length) wall(this.paint,this.guarded);
    if (this.standard!=null) {
      const c=this.active;
      const opacity=c?.name==='Rally' ? (c.impact==null ? 0 : ramp((c.time-c.impact-141)/154)) : 1;
      planted(this.paint,this.standard,opacity);
    }
    if (this.sheltered.length) {
      const c=this.active;
      shields(this.paint,this.sheltered,c?.blessing,c?.impact==null ? 0 : c.time-c.impact);
    }
    if (this.pulse) {
      this.pulse.ms += ms;
      if (this.pulse.ms>=200) { this.skip(); return false; }
      this.paint.start(null);
      const art=this.pulse.art;
      const ink=art===SNARE ? 0xb356ff : art===HERALD ? 0xffad73 : art===DAWN ? 0xb9fcff : art===GLOOM ? 0xb087ff : art===PEARL ? 0xffeaff : art===ECHO ? (this.pulse.control ? 0x69ffbf : 0xc483ff) : undefined;
      brand(this.paint,this.pulse.square,this.pulse.ms/200,art===GALE || art===RIME ? 0x72cfff : art===RIDGE ? 0xc3da55 : ink);
      this.paint.finish();
      return true;
    }
    const c = this.active;
    if (!c) return false;
    const stampAt=c.art===RIDGE ? 208 : c.art===RIME ? 234 : 0;
    const stamp=c.time<stampAt ? c.king : undefined;
    c.time += ms/c.pace;
    if (stamp && c.time>=stampAt) {
      this.scene.kickCamera(.47,0,-1);
      this.scene.pulseTileDip(stamp.square);
    }
    const recovery=c.name==='Rally' ? 316 : c.lift && !c.blessing ? 431 : 625;
    if (c.time > (c.impact==null ? 3000 : c.impact+recovery)) { this.skip(); return false; }
    this.draw(c);
    return true;
  }

  skip() {
    if (!this.active && !this.pulse) return;
    const c=this.active;
    reveal(c?.returning);
    c?.king?.restore();
    c?.lift?.settle();
    c?.quake?.settle();
    if (c && c.impact==null) this.mark(c.target,c.ply,c.art,c.move,c.name==='SkyLift',c.loan,c.first);
    this.active = this.pulse = undefined;
    this.paint.clear();
  }

  private reset() {
    this.skip(); this.scars = []; this.seen = this.animated = false;
    this.passive=undefined;
    this.standard=undefined;
    this.paint.standard.hide();
    this.states([]);
    this.stones();
  }

  dispose() {
    this.active?.quake?.settle();
    reveal(this.active?.returning);
    this.active?.king?.restore();
    this.active?.lift?.settle();
    this.context=undefined;
    this.stopDrawing();
    this.stop.forEach(stop => stop());
    this.paint.dispose();
  }
}
