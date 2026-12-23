// A cut travels through the target. The wind-up, planted contact and spray all use the same direction
// and the same scene clock, including the held frame. No timers or separate animation loop.
import * as THREE from 'three';
import { fallbackPoint, figurePoint, type StrikePoint, type StrikeFigure } from './FigurePoints';
import { TILE_SIZE } from '../types';
import type { PaperPrimitiveBuilder, PaperTrackType, PaperVfxEnv, PaperVfxInstance } from './PaperVfx';
import type { Brush } from './StrikeInk';
import { drawSabre, followCut } from './Sabre';
import { Flinch, tileGlints } from './Backwash';
import { closeIn, facingScale, shotWeight, Stance } from './Duel';
import { stoneImpact } from './Stone';
import { biteCarry, clawCut, fangs } from './Tear';
import { silverWake } from './Silver';
import { Arrow, drawStep, flightMs, glimmer } from './Arrow';
import { dive } from './Dive';
import { feather, hammer } from './Grace';
import { arms, weapon, type Arm } from './Weapons';
import { CLATTER_MS, fragments } from './Fragments';
import { COOL_MS, Embers, flare, temper } from './Embers';

const clamp = (v: number) => Math.max(0, Math.min(v, 1));
const smooth = (v: number) => { const t = clamp(v); return t*t*(3-2*t); };
const rand = (i: number) => { const n = Math.sin(i * 71.734 + 2.45) * 43758.5453; return n - Math.floor(n); };
const WHITE = 0xfff9ef;
// The floor, airborne trail and neighbouring cards share the light of one source.
const SILVER = { hot: 0xd2f9ff, edge: 0x48d5ff, pool: 0x2a80dc, tint: '#89daff' };
const CRIMSON = { hot: 0xffccae, edge: 0xf63737, pool: 0xe71021, tint: '#ff4232' };
const IVORY = { hot: 0xffedcd, edge: 0xf7c8a4, pool: 0x936866, tint: '#ffceae' };
const SUN = { hot: 0xffffbe, edge: 0xffb02d, pool: 0xff7210, tint: '#ffae32' };
const JADE = { hot: 0xf6ffe2, edge: 0x76fee3, pool: 0x07896d, tint: '#94ffdb' };
const STEEL = { hot: 0xeceaff, edge: 0xb1beff, pool: 0x4c56c4, tint: '#a3a6ff' };
const chips = Array.from({ length: 64 }, (_, i) => ({
  angle: rand(i) * 2 - 1, speed: 0.55 + rand(i+74) * 1.15, delay: rand(i+190) * 0.09,
  twist: rand(i+123) * 13 - 6.5, width: 0.5 + rand(i+317), heat: rand(i+403),
}));

/** Times relative to impact. Return to neutral before the mover takes its new square. */
export function pressure(ms: number, lead: number) {
  const f = clamp(1 + ms / Math.max(1, lead));
  const load = smooth(f / 0.41) * (1 - smooth((f - 0.63) / 0.3));
  const hit = smooth((f - 0.67) / 0.33) * (1 - smooth((ms - 55) / 125));
  return { load, hit };
}

export class Strike {
  private readonly x: number;
  private readonly y: number;
  private readonly tier: number;
  private readonly beast: boolean;
  private readonly heavy: boolean;
  private readonly bow?: Arrow;
  private readonly arm?: Arm;
  private readonly queen: boolean;
  private readonly power: number;
  private readonly knight: boolean;
  private readonly rook: boolean;
  private readonly paladin: boolean;
  private readonly palette: typeof SILVER;
  private readonly stance: Stance;
  private readonly target?: Stance;
  private readonly focus: number;
  private readonly depth: number;
  private readonly nearRank: boolean;
  private readonly center: THREE.Vector3;
  private quake = false;
  private contact = false;
  private readonly side: number;
  private readonly leftRim: boolean;
  private readonly farRank: boolean;
  private readonly targetRoom: number;
  private readonly strikerRoom: number;
  private readonly wrist = new THREE.Vector3();
  private readonly grip = new THREE.Vector2();
  private readonly boots = new THREE.Vector2();
  private readonly raised = new THREE.Vector2();
  private planted?: THREE.Vector3;
  private readonly neighbours: Flinch[] = [];
  private readonly embers?: Embers;
  readonly clatterMs?: number;
  private mirror = 1;
  private posed = true;
  private lit = true;

  constructor(private readonly env: PaperVfxEnv, private readonly inst: PaperVfxInstance, private readonly striker: StrikeFigure,
              private readonly lead: number, from: number, private readonly to: number, flank?: number,
              private readonly rehearsal?: THREE.Group) {
    const sign = env.host.flipped ? -1 : 1;
    this.leftRim = (to & 7) === (env.host.flipped ? 7 : 0);
    this.nearRank = (from >> 3) === (env.host.flipped ? 7 : 0);
    this.farRank = (to >> 3) === (env.host.flipped ? 0 : 7);
    // The header fades over the high rank. Keep the helmet below the
    // flag at the left corner and a sideways recoil inside either file.
    this.targetRoom = this.farRank ? this.leftRim ? .29 : .49 : (to&7)===0 || (to&7)===7 ? .72 : 1;
    const dx = sign * ((to & 7) - (from & 7)), dy = sign * ((to >> 3) - (from >> 3));
    const len = Math.hypot(dx, dy) || 1;
    this.x = dx / len; this.y = dy / len;
    this.side = (inst.timeline.id === 'knight-impact' ? Math.sign(dx) : Math.sign(flank ?? 0)) || (dx < 0 ? -1 : 1);
    const id = inst.timeline.id;
    this.beast = id.startsWith('beast-maul');
    this.tier = id === 'beast-maul-3' ? 2 : id === 'beast-maul-2' ? 1 : 0;
    this.heavy = id === 'ogre-slam' || id === 'rook-ram' || id === 'guard-bash';
    if (id === 'paper-shot') this.bow = new Arrow(flightMs(from,to,env.host.renderer.domElement),
      drawStep(from,this.y,env.host.flipped,env.host.allPieces()));
    this.queen = id === 'queen-sweep';
    this.knight = id === 'knight-impact';
    this.rook = id === 'rook-ram';
    this.paladin = id === 'paladin-lance';
    this.strikerRoom = this.farRank && (this.knight || this.paladin || !dy) ? this.leftRim ? .24 : .53 : 1;
    if (Object.hasOwn(arms,id)) this.arm = id as Arm;
    this.palette = this.arm ? arms[this.arm] : this.queen ? SILVER : this.knight ? STEEL : this.beast ? CRIMSON : this.bow ? JADE : this.paladin ? SUN : IVORY;
    this.stance = new Stance(rehearsal ?? striker.hingeGroup);
    this.center = inst.anchors.impact.clone();
    this.focus = this.queen || this.paladin || this.bow ? 1 : this.heavy || this.knight ? .84 : this.beast ? .57 + .16*this.tier : id==='paper-lunge' ? .12 : .6;
    this.power = this.beast ? 0.84 + this.tier * 0.25 : this.rook ? 1.27 : this.heavy ? 1.14 : this.knight ? .92 : id === 'paper-lunge' ? 0.65 : 1;
    const emphasis = this.bow ? 1.09 - .09*Math.abs(this.y) : this.queen || this.knight || this.paladin ? 1.3 :
      this.beast ? .83 + .1*this.tier : id==='paper-lunge' ? .245 : this.heavy ? 1.13 : 1.32;
    this.depth = rehearsal ? 0 : emphasis*env.lens.history.take(id);
    if (rehearsal) return;
    if (inst.victim && (this.bow || this.knight || this.paladin)) this.clatterMs = CLATTER_MS;
    const tint = temper(id);
    if (inst.victim && tint) this.embers = new Embers(tint,this.bow ? 28 : this.knight ? 23 : this.queen ? 17 : 13);
    if (inst.victim) this.target = new Stance(inst.victim.hingeGroup);
    for (const p of env.host.allPieces()) {
      if (p === inst.victim || p === striker || p.square < 0) continue;
      const x = sign*((p.square & 7)-(to & 7)), y = sign*((p.square >> 3)-(to >> 3));
      if ((x || y) && Math.abs(x)<=1 && Math.abs(y)<=1) this.neighbours.push(new Flinch(p,x,y));
    }
  }

  /** These silhouettes live in the two warm ink draws. Do not build a second card on top of them. */
  draws(type: PaperTrackType): boolean {
    // The board already advances a melee attacker. There is no actor for the
    // generic hop or lean, but both would still need a timer and a primitive.
    if (!this.inst.actor && (type==='hop' || type==='lean')) return true;
    if (this.arm) return type === 'slash' || type === 'star' || type === 'victim' || type === 'shock';
    if (type==='victim' && (this.queen || this.paladin || this.knight || this.bow)) return true;
    if (this.paladin) return type === 'star' || type === 'slash';
    if (this.bow) return type === 'bolt' || type === 'star' || type === 'ribbon' || type === 'stack' || type === 'lean' || type === 'bits';
    return this.beast && type === 'star';
  }

  private pose(ms: number, focus: number): void {
    if (!this.posed) return;
    if (ms >= (this.queen ? 490 : this.tier===2 ? 545 : this.knight || this.bow ? 440 : 370)) { this.relax(); return; }
    const { load, hit } = this.bow ? pressure(ms + this.bow.flight, this.lead - this.bow.flight) : pressure(ms, this.lead);
    const g = this.rehearsal ?? this.striker.hingeGroup, side = this.side;
    const registerTip = this.knight || this.paladin || this.arm==='paper-lunge';
    const swing = this.striker.currentBank?.kind==='attack';
    this.mirror = swing && this.knight ? -side : facingScale(this.striker.currentBank, this.x || (this.queen ? side : 0));
    if (this.paladin || swing && this.arm==='paper-lunge') this.mirror = Math.sign(this.x) || (this.leftRim ? -1 : side);
    const weight = this.heavy || this.knight;
    const across = this.x * (this.queen ? .38 : .29) + side * Math.abs(this.y) * (this.queen ? .46 : weight ? -.23 : .28);
    const reach = this.beast ? .38 + .056 * this.tier : this.rook ? .39 : weight ? .25 : this.queen ? .16 - .36 * Math.abs(this.y) : .14;
    const foot = this.inst.anchors.foot, at = this.striker.root.position;
    const bite = this.beast ? Math.max(hit, biteCarry(ms, Math.hypot(at.x-foot.x,at.z-foot.z)/TILE_SIZE)) : hit;
    const lunge = this.bow ? -.08 * load : -(this.queen ? .22 : .14) * load + reach * bite;
    const height = this.rook ? .71*load : this.beast ? hit*(.21 + .032*this.tier) : this.bow ? .069*load + .029*hit : hit*.05;
    g.position.x = TILE_SIZE * (lunge * this.x - side * load * (this.queen ? .1 : .055));
    g.position.z = -TILE_SIZE * lunge * this.y;
    g.position.y = TILE_SIZE * height;
    g.rotation.z = across * (load - hit * (this.bow ? .28 : this.queen ? .28 : .85));
    const drive = this.queen ? followCut(ms) : 0;
    if (this.beast) {
      const pounce = bite * Math.max(0,-this.y);
      const up = bite * Math.max(0,this.y);
      const stretch = up * (1-.18*this.tier);
      g.rotation.z += Math.sign(this.x || 1)*(.82*up - .86*pounce);
      g.position.y += TILE_SIZE*.14*up;
      g.position.z += TILE_SIZE*(.55*pounce-.26*stretch);
      g.position.x += TILE_SIZE*this.x*(.51*stretch-.23*pounce);
    }
    if (this.bow) {
      // Step to the open side of the firing line, keeping the intervening soldier readable.
      const brace = smooth((ms+this.lead)/168)*(1-smooth((ms-189)/241));
      g.position.x += TILE_SIZE * (this.bow.step*brace - this.x*.13*load);
      g.rotation.z = (.16*this.y+.34*this.x)*load - .089*this.x*hit;
      g.position.z += TILE_SIZE*.084*this.y*brace;
    }
    if (this.queen) {
      const plant = hit + (1-hit)*drive;
      g.position.x -= TILE_SIZE*(this.x*.075*drive + side*(.409*plant + .183*hit)*Math.abs(this.y));
      g.rotation.z -= side*.45*drive;
      if (this.x && !this.y) g.rotation.z *= .62;
      g.position.y += TILE_SIZE*.078*drive;
    }
    if (this.knight) {
      // Leave a sliver of sky between the crests until the point meets the chest.
      const drop = smooth((ms+138)/76)*(1-smooth((ms+69)/70));
      g.rotation.z = side*(.14*load - (swing ? .17 : .69)*hit);
      g.position.x -= TILE_SIZE * side * (.57*hit*Math.abs(this.y) + .38*drop);
    }
    if (this.arm==='paper-lunge') {
      const jab = Math.max(hit,smooth((ms-12)/36)*(1-smooth((ms-150)/182)));
      g.position.x += TILE_SIZE*this.x*.61*jab;
      g.position.z -= TILE_SIZE*this.y*.45*jab;
      g.rotation.z = this.mirror*(-.19*load + .45*this.y*hit);
    }
    if (this.paladin) {
      g.rotation.z = this.mirror*(swing ? .12*load + .47*hit : .79*load + .24*hit);
      const follow = smooth((ms-20)/91)*(1-smooth((ms-104)/156));
      // A diagonal lunge starts farther to the side than a straight one.
      // Register the hammer's head at the chest on either side of the board.
      const target = this.inst.anchors.victimFoot;
      const across = (target.x-foot.x)/(TILE_SIZE*this.striker.root.scale.x);
      const wind = swing ? -.46*load : .18*load;
      g.position.x += TILE_SIZE*(this.mirror*(wind - .61*hit - .21*follow) + (across - .14*this.x)*hit);
      if (swing && ms<0) {
        // Raise the hammer beside the defender. A straight lift would pass
        // through the face before the downstroke has even started.
        const gather = smooth((ms+this.lead)/(.51*this.lead))*(1-smooth((ms+79)/67));
        g.position.x -= TILE_SIZE*this.mirror*(1.06-.58*Math.abs(this.x))*gather;
      }
      g.rotation.z -= this.mirror*.17*follow;
      g.position.y += TILE_SIZE*(.16*load + .14*hit);
      g.position.z -= TILE_SIZE*.39*this.y*hit;
    }
    const crouch = this.rook ? hit*.21 : this.knight ? .15*hit - .13*load : (this.beast ? .16 + .035*this.tier : this.heavy ? .24 : .14) * load;
    const push = closeIn(ms,this.lead)*focus;
    const sweep = this.knight || this.paladin;
    const size = 1 + this.strikerRoom*((this.queen ? .39 : this.beast ? .45 : this.bow ? .49 : sweep ? .39 : .31)*focus
      + (this.queen ? .205 : this.bow || sweep ? .134 : .091)*push);
    const rearUp = this.tier===2 ? smooth((ms-178)/126)*(1-smooth((ms-384)/157)) : 0;
    this.stance.set(this.mirror*size*(1+crouch*.33-hit*.035+.13*rearUp),size*(1-crouch+hit*.055-.073*drive+.32*rearUp));
    const rear = 1 + this.targetRoom*((this.bow ? .573 : this.queen ? .46 : sweep ? .414 : .31)*focus
      + (this.bow ? .202 : this.queen ? .18 : sweep ? .138 : .093)*push);
    this.target?.set(rear, rear);
    // Keep the blow at chest height while the defender braces, then let the figure escape it.
    const { impact, victimFoot } = this.inst.anchors;
    // A figure with its own chest position already accounts for the pose and lens.
    const victim: StrikeFigure | undefined = this.inst.victim;
    if (ms<=0 && victim?.strikePoint && figurePoint(victim,'chest',1+ms/this.lead,0,this.wrist))
      impact.copy(this.env.layer.worldToLocal(this.wrist));
    else if (ms < 0) impact.lerpVectors(victimFoot, this.center, this.paladin ? rear*.77 : this.bow ? rear*.96 : this.queen || this.knight || this.arm && this.arm!=='paper-lunge' ? rear*.87 : rear);
    if (this.queen && this.x && ms<275) {
      // In profile the outstretched glove reaches a full square beyond the
      // skirt. Keep it behind the point, even as the shoulder follows through.
      if (this.point('hand',1)) {
        const d = Math.max(0,.48+this.grip.x*this.x+this.grip.y*this.y);
        const press = smooth((ms+194)/161)*(1-smooth((ms-53)/222));
        this.grip.set(this.x*d,this.y*d);
        this.env.ink.air.slide(this.grip);
        g.position.x += this.grip.x*press/this.striker.root.scale.x;
        g.position.z += this.grip.y*press/this.striker.root.scale.z;
      }
    }
    if (registerTip && hit && ms<=0 && this.point('tip',1)) {
      // Slide the last part of the swing into the opponent. Use the terminal
      // pose throughout the approach so a new painting cannot jerk the feet.
      this.env.ink.air.slide(this.grip);
      const scale = this.striker.root.scale;
      g.position.x += this.grip.x * hit / scale.x;
      g.position.z += this.grip.y * hit / scale.z;
      if (ms === 0) this.planted = g.position.clone().multiply(scale).add(at);
    }
    if ((swing || this.striker.currentBank?.kind==='still') && this.knight && ms < 0) {
      const fall = smooth((ms+163)/75) * (1-smooth((ms+42)/42));
      g.position.x -= TILE_SIZE * side * .46 * fall;
      g.position.z -= TILE_SIZE * (this.farRank ? .21 : swing ? .79 : .35) * fall;
    }
    if (this.planted && ms>0 && ms<354) {
      // Keep the feet where the weapon struck as the root finishes its
      // glide. Land once, after the opponent has cleared the square.
      const scale = this.striker.root.scale;
      const land = this.knight || this.paladin ? smooth((ms-121)/196) : smooth((ms-85)/235);
      this.wrist.lerpVectors(this.planted,victimFoot,land).sub(at).divide(scale);
      const weight = 1-smooth((ms-275)/79);
      g.position.x += (this.wrist.x-g.position.x)*weight;
      g.position.z += (this.wrist.z-g.position.z)*weight;
    }
    // Keep the skirt and the overhead wind-up inside the frame on the outside files.
    if (this.queen || this.paladin && ms<0) {
      const scale = this.striker.root.scale.x;
      const room = TILE_SIZE * (3.8 - .1*focus);
      g.position.x = (THREE.MathUtils.clamp(at.x+g.position.x*scale,-room,room)-at.x)/scale;
    }
  }

  private point(part: StrikePoint, phase: number, fallback = false): boolean {
    const hit = this.inst.anchors.impact;
    if (!figurePoint(this.striker,part,phase,this.side,this.wrist,phase*this.lead)) {
      if (!fallback) return false;
      fallbackPoint(this.striker,this.inst.timeline.id,this.side*this.mirror,this.wrist);
    }
    this.env.layer.worldToLocal(this.wrist);
    this.env.ink.air.at(hit.x,hit.y,hit.z).project(this.wrist,this.grip);
    return true;
  }

  private relax(): void {
    if (!this.posed) return;
    this.posed = false;
    const g = this.striker.hingeGroup;
    g.position.set(0, 0, 0); this.stance.reset(); this.target?.reset(); g.rotation.z = 0;
  }

  private light(ms: number): void {
    if (!this.lit) return;
    const k = clamp(1 - Math.abs(ms) / (ms < 0 ? 70 : 210)) ** 2;
    const cool = this.queen && ms < -70 ? .105 * pressure(ms,this.lead).load : 0;
    if (this.queen) {
      const reflected = smooth((ms+85)/87)*(1-smooth((ms-32)/257));
      this.striker.setFlash(.044*k+cool, '#29c9ff', this.side*this.mirror*reflected*.68);
      this.inst.victim?.setFlash(.027*k, '#28c1ff', -this.side*reflected*.84);
    } else if (this.arm || this.paladin || this.knight || this.bow) {
      const edge = smooth((ms+83)/83)*(1-smooth(ms/(this.arm ? 177 : 246)));
      const side = this.paladin ? this.mirror : this.bow ? Math.sign(this.x || -this.y) : this.side;
      const cast = this.bow ? smooth((ms+this.bow.flight+146)/146)*(1-smooth((ms+this.bow.flight)/100)) : edge;
      this.striker.setFlash(this.bow ? 0 : .046*k,this.palette.tint,side*this.mirror*cast*(this.bow ? .44 : .72));
      this.inst.victim?.setFlash(.06*k,this.palette.tint,-side*edge*(this.bow ? .63 : 1));
    } else if (!this.heavy && ms<240) this.striker.setFlash(.15*k*this.power, this.palette.tint);
    if (ms >= (this.embers ? 451 : 330)) { this.extinguish(); return; }
    const echo = this.embers && ms>180 ? flare(ms) : 0;
    if (ms>=0) for (const n of this.neighbours)
      n.update(ms,this.power,this.env.ink.floor,this.heavy ? undefined : this.palette.tint,echo,this.embers?.light.tint);
  }

  private extinguish(): void {
    if (!this.lit) return;
    this.lit = false;
    if (!this.heavy) this.striker.setFlash(0);
    if (this.queen || this.arm || this.knight || this.bow || this.paladin) this.inst.victim?.setFlash(0);
    for (const n of this.neighbours) n.reset(!this.heavy);
  }

  cooling(ms: number): boolean {
    return !!this.embers && ms<COOL_MS;
  }

  update(ms: number): void {
    if (ms < -this.lead) return;
    if (ms>=0 && this.embers && this.inst.victim) {
      const a = this.bow?.bearing;
      const dx = a!=null ? Math.cos(a) : this.queen ? this.side : this.x;
      const dy = a!=null ? Math.sin(a) : this.queen ? this.y*.41 : this.y;
      this.embers.draw(this.env.ink,this.inst.victim.root.position,ms,dx,dy);
    }
    if (ms>620 && !this.heavy && !this.posed && !this.lit) return;
    if (!this.contact && ms >= 0) { this.contact = true; ms = 0; }
    const out = this.queen ? smooth((ms - 242)/248) : this.tier===2 ? smooth((ms-301)/241)
      : this.knight || this.bow ? smooth((ms-195)/245) : smooth((ms - 126)/244);
    const k = smooth((ms + this.lead) / this.lead) * (1 - out) * this.focus;
    const { air, floor } = this.env.ink, { victimFoot: foot, impact, foot: start } = this.inst.anchors;
    const flight = this.bow ? smooth(1+ms/this.bow.flight) : 0;
    const push = (this.bow ? .42*smooth(1+ms/this.lead) + .58*flight : closeIn(ms,this.lead))*(1-out)*this.focus;
    this.pose(ms,k);
    if (this.rehearsal) return;
    const frame = shotWeight(ms,this.lead,this.depth);
    const carry = smooth(ms/161);
    const along = this.bow ? .25+.29*flight+.069*carry : this.knight ? .42+.32*closeIn(ms,this.lead) : .41+.2*closeIn(ms,this.lead);
    const rise = this.bow ? .68+.17*this.y+(.12+.15*this.y)*carry-(this.nearRank ? .15 : 0) :
      .83+.29*carry+(this.knight ? .43*(1-closeIn(ms,this.lead)) : 0);
    const across = (this.bow?.step ?? 0)*.48+this.side*carry*.18;
    this.env.lens.track(frame,this.inst.worldAnchors.foot,this.inst.worldAnchors.victimFoot,along,across,rise*(this.farRank ? .65 : 1),this.depth);
    this.light(ms);
    const shade = Math.max(k,frame*this.focus);
    if (shade) {
      floor.shade(foot.x*.65+start.x*.35, foot.z*.65+start.z*.35, .64*shade);
      const center = this.bow ? 1.46-.58*flight+.43*Math.abs(this.x*this.y) : .38;
      const isolate = this.bow || this.paladin || this.knight;
      air.at(impact.x, impact.y, impact.z).vignette(-this.x*center, -this.y*center,
        .53*shade+(isolate ? .28 : .24)*push, isolate ? push : 0);
    }
    if (ms >= 0 && !this.quake) {
      this.quake = true;
      if (this.heavy || this.knight || this.paladin) this.env.host.pulseTileDip?.(this.to,0.15);
      for (const n of this.neighbours) this.env.host.pulseTileDip?.(n.piece.square, .046*this.power);
    }
    if (this.heavy) {
      stoneImpact(this.env.ink, start, foot, ms, pressure(ms,this.lead).load, this.x, this.y, this.rook, this.power);
      return;
    }
    if (this.beast) {
      this.point('tip',1+ms/this.lead,true);
      fangs(air,this.grip,ms,this.lead,this.tier);
      clawCut(this.env.ink, impact, foot, ms, this.x, this.y, this.tier);
    }
    const phase = 1+ms/this.lead;
    const tip = ms < 310 && (this.paladin || this.knight || this.arm==='paper-lunge'
      ? this.point('tip',phase,!this.knight) : this.arm && this.point('hand',phase,true));
    if (tip && this.paladin) {
      if (phase<.93 && this.striker.currentBank?.kind==='attack') this.raised.copy(this.grip);
      hammer(this.env.ink,this.grip,foot,ms,this.lead,this.raised);
    }
    else if (tip && this.arm) weapon(air,this.arm,this.grip,ms,this.lead);
    if (this.knight && ms<262) {
      const p = this.striker.root.position;
      this.wrist.set(0,0,0);
      this.env.layer.worldToLocal(this.striker.hingeGroup.localToWorld(this.wrist));
      air.at(impact.x,impact.y,impact.z).project(this.wrist,this.boots);
      if (!tip) this.grip.set(0,0);
      dive(this.env.ink,ms,this.lead,this.side,this.grip,this.boots,p,foot,this.striker.currentBank?.kind==='still');
      if (ms<0) return;
    }
    if (this.bow) {
      this.bow.draw(this.env, this.inst, this.striker, ms, this.lead, this.x);
      if (ms < 0) return;
    }
    if (this.queen && ms < 390) {
      this.point('hand',phase,true);
      drawSabre(air, ms, this.lead, this.x, this.y, -this.side, this.grip);
    }
    if (ms < 0) {
      const { load, hit } = pressure(ms, this.lead);
      const k = (load + hit * 0.7);
      // The pool of light travels with the weapon, even across the file
      // as the Paladin steps out to make room for the overhead swing.
      const { position, scale } = this.striker.root;
      const plant = this.striker.hingeGroup.position;
      floor.tile(position.x+plant.x*scale.x,position.z+plant.z*scale.z).spot(0,.25,1.65,1.6,0x152546,k*.4,1);
      if (this.paladin && tip) floor.tile(this.wrist.x,this.wrist.z);
      floor.spot(0, 0.25, 1.2, 0.88, this.beast ? 0xdf1122 : this.palette.pool, k * 0.65);
      if (this.queen || this.paladin || this.arm || this.beast) return;
      const side = this.x < 0 ? -1 : 1;
      const a = this.inst.anchors.bow;
      air.at(a.x, a.y, a.z);
      const x = -side * (0.42 + 0.24 * load), y = 0.03 + 0.12 * load;
      air.spot(x, y, 0.59, 0.54, this.palette.edge, k * 0.51);
      air.streak(x-0.24, y, 0.43, 0, 0.016, WHITE, load);
      air.streak(x, y-0.11, 0, 0.34, 0.022, WHITE, load);
      return;
    }
    if (ms > 620) return;
    const t = ms * 0.001, power = this.power;
    const { pool, edge, hot: core } = this.palette;
    const hot = (1 - clamp(t / .134))**2;
    const light = (1 - clamp(t / .46))**2;
    const size = power * (1.8 + 0.45 * (1 - hot));
    floor.tile(foot.x, foot.z);
    if (this.bow) glimmer(floor,foot,ms);
    else {
      floor.spot(0,.26,size,size,pool,light*(this.beast || this.arm ? .69 : .84),this.beast ? .57 : 0);
      floor.spot(0,.18,size*.55,size*.42,edge,(light+hot)*(this.beast || this.arm ? .28 : .41));
      floor.spot(0,-.05,size*.25,size*.7,edge,light*.33);
    }
    if (ms>0 && ms<290) tileGlints(floor,foot,ms,edge,power,this.queen ? .84*this.side : this.x,this.y);
    air.at(impact.x,impact.y,impact.z);
    if (!this.bow) {
      air.spot(0,0,.82*power,.65*power,pool,hot*.25);
      air.spot(0,0,.35*power,.33*power,edge,hot*(this.beast ? .49 : .26));
      air.spot(0,0,.14,.132,core,hot*(this.beast ? .93 : .44));
    }
    if (this.queen) {
      silverWake(this.env.ink, foot, this.inst.victim?.root.position ?? foot, ms, this.x, this.y, this.side);
      return;
    }
    const body = this.inst.victim?.root.position;
    if (body && (this.knight || this.bow || this.paladin)) {
      // The second impulse comes from the moving body rather than the now empty square.
      const trail = smooth(ms/161)*(1-smooth((ms-185)/198));
      floor.tile(body.x,body.z);
      floor.spot(0,.56,1.19,1.13,pool,trail*(this.bow ? .57 : .81));
      floor.spot(0,.39,.67,.55,edge,trail*(this.bow ? .39 : .74));
      if (ms>196) {
        air.at(body.x,body.y,body.z);
        scatter(air,floor,t-.196,this.x,this.y,edge,this.paladin,!!this.bow);
        air.at(impact.x,impact.y,impact.z);
      }
    }
    // Spray past the opponent's feet. The brightest flecks move ahead of the fallen silhouette.
    const angle = this.bow?.bearing ?? Math.atan2(this.y,this.x) + (this.beast ? 1.18*this.side : 0);
    for (let i = 0; i < Math.floor((this.bow ? 64 : this.beast ? 32 : this.arm ? 27 : 44)*power); i++) {
      const p = chips[i], dt = t + .035 - p.delay * (i % 3 ? .59 : 1);
      if (dt <= 0) continue;
      const a = angle + p.angle * (i % 4 ? this.bow ? .93 : .61 : 3.3);
      const f = 1 - clamp(dt / (0.24 + 0.32 * p.heat));
      if (!f) continue;
      const d = (this.bow ? .53 + 1.01 * (1 - Math.exp(-dt * 7.3)) : 0.19 + 1.08 * (1 - Math.exp(-dt * 7.1))) * power * p.speed;
      const vx = Math.cos(a), vy = Math.sin(a), x = vx*d, y = vy*d + dt * (1.08 - 3.95*dt);
      if (i % (this.beast ? 2 : 5) === 0 && t > 0.035) {
        scrap(air, x, y, p.twist * dt * 2, 0.128 * p.width * Math.sqrt(f), f, this.beast ? 0xac142d : edge);
      } else {
        const length = (.07 + .21*hot + .145*light) * p.width * f * (this.beast || this.arm ? .66 : this.bow ? .58 : 1);
        const gold = this.bow && i%3 === 0;
        air.spot(x, y, 0.135 * f, 0.135 * f, gold ? 0xff9723 : pool, f * .46);
        air.streak(x-vx*length, y-vy*length, vx*length, vy*length, (0.012 + 0.014*hot) * p.width, gold ? 0xffcc4b : p.heat > 0.45 ? core : edge, f);
      }
    }
    if (this.bow || this.paladin || this.knight) {
      const a = this.bow ? angle : Math.atan2(-.85,(this.paladin ? this.mirror : this.side)*.64);
      hotSparks(air,t,a,edge,pool);
      if (body && this.inst.victim) fragments(this.env.ink,body,ms,this.inst.victim.pieceCode,this.x,this.y,edge);
    }
  }

  end(): void { this.relax(); this.extinguish(); }
}

// The nearest fragments flare wide and soft. The distant ones trail bright
// points. Both start just beyond the weapon and cool on their way down.
function hotSparks(air: Brush, t: number, angle: number, edge: number, pool: number) {
  for (let i=0;i<36;i++) {
    const p = chips[i+7], near = i%5===0;
    const dt = t+.032-p.delay*.9, life = .32+.26*p.heat;
    if (dt<=0 || dt>=life) continue;
    const k = dt/life, out = 1-(1-k)**3;
    const a = angle+p.angle*(near ? 1.44 : 1.13);
    const dx = Math.cos(a), dy = Math.sin(a);
    const d = .38+(near ? 1.85 : 1.36)*p.speed*out;
    const x = dx*d, y = dy*d+.81*k-1.52*k*k;
    const f = (1-k)**1.46*smooth(dt/.056);
    const width = (near ? .064+.05*out : .026)*p.width;
    const warm = i%3!==1;
    const color = warm ? 0xff9329 : edge;
    air.spot(x,y,width*3.8,width*3.25,warm ? 0xff6313 : pool,(near ? .36 : .64)*f);
    if (near) air.spot(x,y,width*1.31,width*1.2,color,.97*f,0,1.8);
    const tail = (.065+.23*(1-k)**2)*p.width;
    air.streak(x-dx*tail,y-dy*tail,dx*tail,dy*tail,width*(near ? .37 : .49),warm ? 0xffd076 : 0xf5fff9,f);
  }
}

/** A few bright-edged pieces hold the colour and direction of the blow as they land.
 * The arrow sheds fletching. Steel skitters along the tiles. Only gold drifts upward. */
function scatter(air: Brush, floor: Brush, t: number, dx: number, dy: number, c: number, gold: boolean, shot: boolean) {
  const angle = Math.atan2(dy,dx);
  // Leave room for both the falling armour and the Paladin's wings.
  for (let i=0;i<(gold ? 30 : shot ? 26 : 32);i++) {
    const p = chips[i+24], u = (t-p.delay)/(.21+.17*p.heat);
    if (u<=0 || u>=1) continue;
    const a = angle + p.angle*(shot && i%4 ? .73 : 3.18);
    const vx = Math.cos(a), vy = Math.sin(a);
    const k = 1-(1-u)**3, r = k*p.speed*(shot ? .79 : gold ? .73 : 1.06);
    const x = vx*r + p.angle*.24, y = vy*r*.73;
    const h = gold ? .27+u*1.42 : .27*(1-u)+4*u*(1-u)*.45*p.heat;
    const opacity = smooth(u*5)*(1-smooth((u-.46)/.54));
    const w = (.06+.051*(1-u))*p.width;
    if (i%3===0) {
      if (gold) feather(air,x,y+h,w*Math.sin(p.twist+u*6),w*1.74,w*.31,opacity);
      else scrap(air,x,y+h,a+u*p.twist,w,opacity,c);
      floor.spot(x,y,.21,.1,0x0c0b22,opacity*.5,1);
    } else {
      const len = w*(shot ? 3.2 : 1.65);
      air.spot(x,y+h,.159,.146,c,opacity*.48);
      air.streak(x-vx*len,y+h-vy*len,vx*len,vy*len,.014,WHITE,opacity);
      floor.streak(x,y,vx*.18,vy*.18,.026,c,opacity*.64);
    }
  }
}

function scrap(b: Brush, x: number, y: number, a: number, length: number, f: number, color: number) {
  const u = length * Math.cos(a), v = length * Math.sin(a), w = Math.sin(a*2) * 0.46;
  b.quad(x-u, y-v, x+v*w, y-u*w, x+u, y+v, x-0.22*v, y+0.22*u, 0x37182d, clamp(2*f));
  b.quad(x-u*0.87, y-v*0.87, x+v*w, y-u*w, x+u, y+v, x+u*0.32, y+v*0.32, w > 0 ? 0xffefd2 : color, clamp(2*f));
}

// The edge runs from the attacker's side through the breast, widening in the middle.
// Three nested strokes form a dark cut, the hot bevel and a fine white edge.
function blade(b: Brush, a: number, lo: number, hi: number, bend: number, width: number, shift: number, alpha: number, edge: number) {
  const dx = Math.cos(a), dy = Math.sin(a);
  for (let pass = 0; pass < 3; pass++) {
    const w = width * (pass === 0 ? 1.26 : pass === 1 ? 1 : 0.35), color = pass === 0 ? edge : pass === 1 ? 0xff972e : 0xffffdb;
    let ax = 0, ay = 0, bx = 0, by = 0;
    for (let i = 0; i <= 18; i++) {
      const k = i/18, t = lo+(hi-lo)*k;
      const x = t*dx - (t*t*bend + shift)*dy, y = t*dy + (t*t*bend + shift)*dx;
      const z = Math.sin(k*Math.PI) * w;
      const cx = x + dy*z, cy = y - dx*z, ex = x-dy*z*0.48, ey = y+dx*z*0.48;
      if (i) b.quad(ax, ay, bx, by, ex, ey, cx, cy, color, alpha, pass === 0 ? 1 : 0.45);
      ax = cx; ay = cy; bx = ex; by = ey;
    }
  }
}

export const drawCut: PaperPrimitiveBuilder = (track, { ink }) => {
  const secondary = track.id === 'slash2';
  const width = track.width ?? 0.6;
  const reach = (typeof track.radius === 'number' ? track.radius : 2.3) / 2.3;
  return {
    update({ inst, u, done }) {
      if (done) return;
      const { impact: p, foot: a, victimFoot: b } = inst.anchors;
      const dx = a ? b.x - a.x : 0, dy = a ? a.z - b.z : 1;
      const sign = dx < 0 ? -1 : 1, id = inst.timeline.id;
      const beast = id.startsWith('beast-maul'), queen = id === 'queen-sweep';
      const heavy = id === 'rook-ram' || id === 'ogre-slam' || id === 'guard-bash';
      if (inst.shared.strike && (queen || beast || heavy || id==='knight-impact')) return;
      const dir = Math.atan2(dy, dx), alpha = smooth(u / 0.14) * (1 - smooth((u - 0.29) / 0.45));
      if (!alpha) return;
      const air = ink.air.at(p.x, p.y, p.z);
      const head = (smooth(u / (secondary ? 0.22 : 0.33)) * 2.35 - 1) * reach;
      const tail = (-0.94 + 2.24 * smooth((u - 0.16) / 0.7)) * reach;
      if (head <= tail) return;
      if (heavy) {
        const x = Math.cos(dir), y = Math.sin(dir);
        for (const j of [-1, 1]) {
          const d = 0.28 + 0.48*u, len = 0.6 * (head - tail);
          air.streak(-0.2*x-y*j*d, -0.2*y+x*j*d, -y*j*len, x*j*len, 0.035, WHITE, alpha*0.81);
        }
      } else if (beast) {
        for (const j of [-1, 0, 1]) blade(air, dir + (secondary ? -0.75 : 0.39), tail*0.76, head*(0.71-0.09*j), -0.24, 0.047*width, j*0.13, alpha, 0x8a0f12);
      } else {
        const a = dir - (queen ? 0.71 : 0.23) * sign;
        blade(air, a, tail, head, sign * (queen ? 0.34 : 0.11), 0.096*width, 0, alpha, queen ? 0x751834 : 0x552719);
        if (queen) blade(air, a, tail, head*0.87, sign*0.39, 0.012, sign*0.14, alpha*0.84, 0x940d22);
      }
    },
    release() {}, dispose() {},
  };
};

// A broken low wave, with gaps left at the fighter's feet. No card texture or tessellation on landing.
export const drawWave: PaperPrimitiveBuilder = (t, { ink }) => {
  const [r0, r1] = Array.isArray(t.radius) ? t.radius : [0.5, 2.4];
  return {
    update({ inst, done, u }) {
      if (done || !t.anchor) return;
      const p = inst.anchors[t.anchor], b = ink.floor.tile(p.x, p.z);
      const r = (r0 + (r1-r0) * (1-(1-u)**3)) / 4, w = 0.048*(1-u);
      for (let i = 0; i < 36; i++) {
        const a = i*Math.PI/18, h = Math.sin(3*a + 1.3);
        if (h <= -0.42) continue;
        const x = Math.cos(a), y = Math.sin(a), v = Math.cos(a + 0.18), z = Math.sin(a + 0.18);
        b.quad(x*r,y*r,v*r,z*r,v*(r-w),z*(r-w),x*(r-w),y*(r-w), 0xeacda6, (0.27 + 0.31*h)*(1-u), 0.5);
      }
    },
    release() {}, dispose() {},
  };
};

/** Small curls of dust stay on the stone. Heavier fragments hop, turn over, skid and lose their shadow
 * as they come to rest. The position follows the same ballistic arc on a short or a long frame. */
export const drawDebris: PaperPrimitiveBuilder = (track, { ink }) => {
  const dust = track.type === 'puffs', n = Math.min(track.count ?? 10, chips.length);
  const colors = Array.isArray(track.colours) ? track.colours.map(c => parseInt(c.slice(1), 16)) : [0xffd983];
  const life = Math.min(dust ? 0.34 : 0.54, track.life?.[1] ?? 0.45);
  const reach = (track.speed?.[1] ?? 0.8) * (dust ? 0.72 : 0.9);
  let active = false;
  return {
    update({ inst, since }) {
      active = since < life;
      if (!active || !track.anchor) return;
      const p = inst.anchors[track.anchor], f = inst.anchors.victimFoot;
      const foot = f ?? p, b = ink.floor.tile(foot.x, foot.z);
      for (let i = 0; i < n; i++) {
        const c = chips[i], t = clamp(since / (life * (0.64 + 0.36 * c.heat)));
        if (t >= 1) continue;
        const angle = c.angle * Math.PI, travel = 1 - (1-t)**3;
        const d = (dust ? 0.13 : 0.06) + reach * (0.24 + c.speed * 0.4) * travel;
        const x = d * Math.cos(angle), y = d * Math.sin(angle);
        if (dust) {
          const radius = (0.05 + 0.18*t) * c.width;
          b.spot(x, y, radius*1.38, radius, colors[i % colors.length], 0.38*(1-t), 1, 1.6);
        } else {
          const lift = t < 0.69 ? 4*t*(0.69-t) : (t-0.69)*(1-t)*3;
          const altitude = (p.y / TILE_SIZE) * clamp(1-t/0.69) + (track.upBoost ?? 0.7) * lift;
          const w = (track.size?.[1] ?? 0.12) * (0.36 + c.heat*0.23) * Math.sqrt(1-t);
          b.spot(x, y, w*1.1, w*0.52, 0x2d1423, 0.38*(1-t), 1);
          const u = Math.cos(c.twist*travel)*w, v = Math.sin(c.twist*travel)*w, s = 0.42*Math.sin(t*c.twist*3);
          const a = ink.air.at(foot.x + x*TILE_SIZE, foot.y + altitude*TILE_SIZE, foot.z - y*TILE_SIZE);
          a.quad(-u, -v, s*v, -s*u, u, v, -0.1*v, 0.1*u, s > 0 ? colors[i%colors.length] : 0x634131, clamp(3*(1-t)));
        }
      }
    },
    busy: () => active,
    release() { active = false; }, dispose() {},
  };
};
