import { describe, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Vector2, Vector3 } from 'three';
import type { RuntimeBank } from '../../painted/character-runtime.mjs';
import { StrikePoses, castingPoint, chargeTurn, drawBow, playSwing, weaponPoint } from './Aim';
import { StrikeInk } from './StrikeInk';
import { arrowPath, drawStep, echoRoom, glimmer } from './Arrow';
import { TILE_SIZE } from '../types';
import { facingScale } from './Duel';
import { biteCarry } from './Tear';
import { captureTiming } from '../PaperCombat';

describe('a bite from the other side', () => {
  it('turns the standing card and preserves a painted turn or strike', () => {
    const beast = { character:'beast', kind:'still' };
    expect(facingScale(beast,-1)).toBe(-1);
    expect(facingScale(beast, 1)).toBe(1);
    expect(facingScale({ ...beast,kind:'attack' },-1)).toBe(1);
    expect(facingScale({ ...beast,character:'rook' },1)).toBe(-1);
    expect(facingScale({ ...beast,character:'archer' },-1)).toBe(1);
    expect(biteCarry(150,0)).toBe(1);
    expect(biteCarry(197,.5)).toBeCloseTo(.5);
    expect(biteCarry(225,1)).toBe(0);
    expect(biteCarry(370,0)).toBe(0);
  });

  it('closes the jaws at impact using only one more image than the selection', () => {
    const seen = new Set(['/character-runtime/open']);
    const poses = new StrikePoses({ has: url => seen.has(url), load: async url => { seen.add(url); } });
    poses.remember([{ ...attack('white','E'), character: 'beast', contactMs:330,
      frames:[{ url:'open',timeMs:240 }, { url:'shut',timeMs:330 }] }]);
    poses.prepare('white', [], 'beast');
    expect(poses.bite('white')).toBeNull();
    poses.prepare('white', ['NE','SE'], 'beast');
    expect(seen.size).toBe(2);
    expect(poses.bite('white')?.frames.map(f=>f.url)).toEqual(['shut','open']);
    expect(poses.bite('black')).toBeNull();
  });

  it('prepares both jaws for an unselected reply, leaving the other army cold', () => {
    const seen = new Set<string>();
    const poses = new StrikePoses({ has: url => seen.has(url), load: async url => { seen.add(url); } });
    poses.remember([{ ...attack('black','E'), character:'beast', contactMs:330,
      frames:[{ url:'open',timeMs:240 },{ url:'shut',timeMs:330 }] }]);
    poses.prepare('black',['SW'],'beast');
    expect(poses.bite('black')?.frames.map(f=>f.url)).toEqual(['shut','open']);
    expect(poses.bite('white')).toBeNull();
    expect(seen.size).toBe(2);
  });
});

function attack(army: string, facing: string): RuntimeBank {
  const id = army === 'white' ? 'arrow' : 'arrowhead-smoke';
  return {
    army, character: 'archer', id: army+facing, kind: 'attack', facing, from: facing, to: facing,
    contactMs: 420, durationMs: 850, canvasSize: [576,448], pivot: [288,382], bodyHeightPx: 320, registrationHeightPx: 320,
    effectAnchors: [255,365,420].map(timeMs => ({ id, timeMs, point: [255,timeMs] })),
    frames: [255,365,442].map(timeMs => ({ timeMs, url: army+facing+timeMs })),
  };
}

describe('painted weapons', () => {
  it('shortens the reflected glints at the near edge and fades before the landing', () => {
    const ink = new StrikeInk(new Group(),new PerspectiveCamera());
    const spot = vi.spyOn(ink.floor,'spot');
    for (const x of [-3.5,.5,3.5]) for (const z of [.5,3.5]) {
      const foot = new Vector3(x*TILE_SIZE,0,z*TILE_SIZE);
      spot.mockClear();
      glimmer(ink.floor,foot,120);
      const highlights = spot.mock.calls.filter(([, , ,h])=>h<.05);
      expect(highlights.length).toBeGreaterThan(10);
      for (const [u,v,w,h] of highlights) {
        expect(Math.abs(x+u)+w).toBeLessThan(4);
        expect(z-v+h).toBeLessThan(4);
      }
      spot.mockClear();
      glimmer(ink.floor,foot,-1);
      glimmer(ink.floor,foot,360);
      expect(spot).not.toHaveBeenCalled();
    }
    ink.dispose();
  });

  it('lets light from an arrow run to the rim in every direction, including at a corner', () => {
    for (const x of [-3.5,.5,3.5]) for (const y of [-3.5,.5,3.5]) {
      for (let i=0;i<16;i++) {
        const dx = Math.cos(i*Math.PI/8), dy = Math.sin(i*Math.PI/8);
        const d = echoRoom(x,y,dx,dy);
        expect(d).toBeGreaterThan(.4);
        expect(Math.max(Math.abs(x+dx*d),Math.abs(y+dy*d))).toBeCloseTo(3.91);
      }
    }
  });

  it('joins the early draw at its current frame and keeps late art out of the shot', async () => {
    const bank = drawBow(attack('black','S'))!;
    for (const [ms,done] of [[142,false],[200,false],[83,true]] as const) {
      const play = vi.fn(async () => {});
      let ready = false;
      const loading = Promise.resolve().then(() => {ready=true;});
      await playSwing({play},{elapsedMs:()=>ms,done},460,()=>ready ? bank : null,loading);
      if (ms===142) expect(play).toHaveBeenCalledWith(bank,{elapsedMs:142,durationMs:bank.durationMs,immediate:true});
      else expect(play).not.toHaveBeenCalled();
    }
  });

  it('leaves the frames cold if a tap cancels the reply before the index arrives', async () => {
    const load = vi.fn(async () => {});
    const aim = new StrikePoses({load,has:()=>false});
    const pending = aim.warm('white','S','archer',async () => aim.remember([attack('white','S')]));
    aim.cancel();
    await pending;
    expect(load).not.toHaveBeenCalled();
  });

  const bank = (character: string, facing: string, army='white') => ({
    ...attack(army,facing), character, contactMs:410,
    frames:[120,216,270,345,370,410,566].map(timeMs => ({ timeMs,url:facing+timeMs })),
  });

  it('allocates one contact per direction and does not decode on a cold tap', () => {
    const seen = new Set<string>();
    const load = vi.fn(async (url: string) => { seen.add(url); });
    const aim = new StrikePoses({ load,has:url=>seen.has(url) });
    const dirs = ['N','NE','E','SE','S','SW','W','NW'];
    aim.remember(dirs.map(f=>bank('queen',f)));
    expect(aim.melee('queen','white','E')).toBeNull();
    expect(load).not.toHaveBeenCalled();
    aim.prepare('white',dirs,'queen');
    expect(seen.size).toBe(8);
    for (const dir of dirs) expect(aim.melee('queen','white',dir)?.frames[0]).toMatchObject({timeMs:0,url:dir+'410'});
    aim.prepare('white',['NE'],'queen');
    expect(aim.melee('queen','white','NE')?.frames.map(f=>f.url)).toEqual(['NE120','NE270','NE345','NE410','NE566']);
    seen.delete('/character-runtime/NE410');
    expect(aim.melee('queen','white','NE')).toBeNull();
    expect(weaponPoint(aim.melee('queen','white','N'))).toBeNull();
  });

  it.each(['white','black'])('uses one %s overhead swing, including the return to the planted stance', army => {
    const load = vi.fn(async (_url: string) => {});
    const aim = new StrikePoses({ load,has:()=>true });
    aim.remember([bank('paladin','SE',army),bank('paladin','NW',army)]);
    aim.prepare(army,['N','NW','S','E'],'paladin');
    expect(load).toHaveBeenCalledTimes(5);
    const clip = aim.melee('paladin',army,'NW')!;
    expect(weaponPoint(clip,.47)![1]).toBeLessThan(210);
    expect(weaponPoint(clip,1)).toEqual([army==='black' ? 660 : 686,435]);
    expect(weaponPoint(clip,1.4)![1]).toBeGreaterThan(435);
    expect(weaponPoint(clip,1.8)).toEqual(weaponPoint(clip,0));
    expect(weaponPoint({ ...clip, id:army+'-still', character:'knight', kind:'still' })).toBeTruthy();
  });

  it('uses the same spear point on either diagonal, with a fallback on an immediate tap', () => {
    const aim = new StrikePoses({ load:async()=>{},has:()=>true });
    aim.remember([{ ...bank('pawn','E'),contactMs:340,
      frames:[120,210,300,340,450].map(timeMs=>({timeMs,url:'jab'+timeMs})) }]);
    for (const dir of ['NW','NE','SW','SE']) {
      const clip = aim.melee('pawn','white',dir)!;
      expect(weaponPoint(clip,.2)).toEqual([420,299]);
      expect(weaponPoint(clip,1)).toEqual([446,310]);
      expect(weaponPoint({ ...clip, kind:'still',id:'white-still' })).toEqual([280,123]);
    }
  });

  it('keeps the hilt on the same painted hand even when only the contact is loaded', () => {
    const aim = new StrikePoses({ load:async()=>{},has:url=>url.endsWith('410') });
    aim.remember([{ ...bank('queen','N'), effectAnchors:[
      {id:'far-palm',timeMs:410,point:[432,161]}, {id:'near-palm',timeMs:410,point:[338,163]},
    ] }]);
    const clip = aim.melee('queen','white','N');
    expect(castingPoint(clip,0,1)).toEqual([432,161]);
    expect(castingPoint(clip,.6,-1)).toEqual([338,163]);
    expect(castingPoint(clip,1.41,1)).toEqual([432,161]);
    expect(castingPoint(null,1,1)).toBeUndefined();
  });

  it('turns through the compass in flight including a reversed bank', () => {
    const start = { ...bank('paladin','SE'),kind:'idle' };
    const right = { ...bank('paladin','SE'),kind:'turn',from:'E',to:'SE' };
    const up = { ...bank('paladin','NE'),kind:'turn',from:'E',to:'NE' };
    const path = chargeTurn([start,right,up],'NE',282);
    expect(path.map(s=>s.bank.frames[0].url)).toEqual(['SE120','NE566']);
    expect(path.reduce((t,s)=>t+s.bank.durationMs,0)).toBe(282);
    expect(chargeTurn([],'N',282)).toEqual([]);
  });

  it('puts a weapon point on the chest without lifting the feet for different camera angles', () => {
    const camera = new PerspectiveCamera(), layer = new Group();
    const ink = new StrikeInk(layer,camera);
    for (const angle of [.61,.92,1.23]) {
      camera.rotation.x = -angle;
      layer.rotation.y = angle*.29;
      ink.start();
      const p = new Vector3(-3,.92,1.4), delta = new Vector2();
      const brush = ink.air.at(1,1.2,2);
      brush.slide(brush.project(p,delta));
      p.x += delta.x;
      p.z += delta.y;
      expect(brush.project(p,delta).length()).toBeLessThan(1e-8);
    }
    ink.dispose();
  });
});

describe('the painted bow', () => {
  it('steps in from either rim and prefers the side without an ally', () => {
    for (const flip of [false,true]) {
      const at = (sq:number) => flip ? 63-sq : sq;
      expect(drawStep(at(16),1,flip,[])).toBeGreaterThan(0);
      expect(drawStep(at(23),-1,flip,[])).toBeLessThan(0);
      const free = drawStep(at(19),1,flip,[{square:at(18)}]);
      expect(free).toBeGreaterThan(0);
      expect(Math.abs(drawStep(at(19),1,flip,[{square:at(18)},{square:at(20)}]))).toBeLessThan(free);
      expect(drawStep(at(19),0,flip,[])).toBe(0);
    }
  });

  it.each(['white','black'])('keeps the %s hand and socket together and never waits for a missing decode', army => {
    const bank = attack(army,'N'), shot = drawBow(bank)!;
    expect(shot.frames.map(f=>f.url)).toEqual([army+'N255', army+'N365', army+'N255']);
    expect(shot.effectAnchors!.map(a=>a.timeMs)).toEqual(shot.frames.slice(0,2).map(f=>f.timeMs));
    expect(drawBow({ ...bank, effectAnchors: [] })).toBeNull();
    const cache = { has: vi.fn(() => false), load: vi.fn() };
    const aim = new StrikePoses(cache);
    aim.remember([bank]);
    expect(aim.ready(army,'N')).toBeNull();
    expect(cache.load).not.toHaveBeenCalled();
    cache.has.mockReturnValue(true);
    expect(aim.ready(army,'N')).toEqual(shot);
    expect(aim.ready(army,'S')).toBeNull();
  });

  it('prepares all six possible shots within the mobile upload budget', () => {
    const directions = ['N','S','W','E','NE','NW'], loaded = new Set<string>();
    const aim = new StrikePoses({ has: url => loaded.has(url), load: async url => { loaded.add(url); } });
    aim.remember(directions.map(f=>attack('black', f)));
    aim.prepare('black', directions, 'archer');
    expect(loaded.size).toBe(6);
    for (const dir of directions) expect(aim.ready('black',dir)?.frames[0].url).toBe('black'+dir+'365');
  });

  it('lowers the bow after the hit only through poses already in memory', () => {
    const loaded = new Set<string>();
    const aim = new StrikePoses({ has:url=>loaded.has(url),load:async url=>{loaded.add(url);} });
    const a = attack('white','N');
    a.frames.push({timeMs:700,url:'lower'},{timeMs:800,url:'rest'});
    aim.remember([a]);
    aim.prepare('white',['N'],'archer');
    expect(loaded.size).toBe(4);
    expect(aim.ready('white','N')?.frames.slice(3).map(f=>f.url)).toEqual(['lower','rest']);
    const shot = aim.ready('white','N')!;
    expect(shot.frames.at(-1)!.timeMs - shot.contactMs!).toBeLessThan(captureTiming('archer',2).follow);
    loaded.delete('/character-runtime/rest');
    expect(aim.ready('white','N')?.frames.at(-1)?.url).toBe('lower');
    expect(loaded.size).toBe(3);
  });

  it('points through the chest back to the hand on every line, even as the victim recoils', () => {
    const hand = new Vector2(-.3,-1.6);
    for (const tip of [new Vector2(0,0), new Vector2(-2,-1), new Vector2(.4,.75), new Vector2(1,-2.5)]) {
      const p = arrowPath(hand,tip,1,1);
      expect(p.x).toBeCloseTo(tip.x);
      expect(p.y).toBeCloseTo(tip.y);
      expect(p.angle).toBeCloseTo(Math.atan2(tip.y-hand.y,tip.x-hand.x));
    }
    const straight = arrowPath(hand,new Vector2(-.3,.4),.5,1);
    expect(straight.x).toBe(hand.x);
    expect(straight.angle).toBeCloseTo(Math.PI/2);
  });
});
