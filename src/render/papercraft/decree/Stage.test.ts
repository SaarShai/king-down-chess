import { expect, it, vi } from 'vitest';
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Texture } from 'three';
import { GameRules } from '../../../game-rules';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import type { PaperBoardScene } from '../PaperBoardScene';
import { squareToWorld, TILE_SIZE } from '../types';
import { prepareDecrees } from './load';
import { Paint, Prints } from './Paint';
import { GLASS } from './Mirror';
import { Stage } from './Stage';
import { BASTION } from './Firewall';
import { boardStates } from '../../effects/states';

const rules=new GameRules({...POWERS_BALANCED,deathTouchReach:true,kings:[{king:'Shadow',power:'DeathTouch'},null]}); // the longer reach of a match from before the first update
const pos=rules.fromFen('4k3/8/8/8/8/4n3/8/4K3 w - - 0 9');

function fixture() {
  const boardGroup=new Group();
  const scene={boardGroup,camera:new PerspectiveCamera(),registerTick:()=>()=>{},requestRender:vi.fn(),
    getPiece:()=>undefined,getTileLift:()=>0,flipped:false} as unknown as PaperBoardScene;
  return scene;
}

it.each([true,false])('prepares the empty board’s ink before a drop, with shader compiler %s',compiler=>{
  const scene=fixture();
  const map=new Texture(), ink=new Mesh(undefined,new MeshStandardMaterial({map}));
  ink.name='ink-sheet';
  ink.visible=false;
  scene.boardGroup.add(ink);
  const compile=vi.fn(), initTexture=vi.fn();
  Object.assign(scene,{renderer:{compile:compiler ? compile : undefined,initTexture}});
  const paint=new Paint(scene);
  try {
    if (compiler) expect(compile).toHaveBeenCalledWith(ink,scene.camera,scene.scene);
    expect(initTexture).toHaveBeenCalledWith(map);
    expect(ink.visible).toBe(false);
  } finally {
    paint.dispose(); ink.material.dispose(); ink.geometry.dispose(); map.dispose();
  }
});

it('marks the captured square even when a tap interrupts the reaching hand',()=>{
  const scene=fixture();
  const load=vi.spyOn(Paint.prototype,'load').mockImplementation(()=>{});
  const print=vi.spyOn(Prints.prototype,'print');
  const stage=new Stage(scene);
  try {
    stage.position(rules,pos);
    const move=rules.legalMoves(pos).find(m=>m.from===sq('e1') && m.captures.includes(sq('e3')))!;
    expect(stage.begin(pos,move,1)?.fixed).toBe(true);
    stage.skip();
    const tile=squareToWorld(sq('e3'),false);
    expect(print.mock.calls.at(-1)?.slice(1,3)).toEqual([tile.x/TILE_SIZE,-tile.z/TILE_SIZE-.04]);
    print.mockClear();
    stage.position(rules,pos);
    expect(print).not.toHaveBeenCalled();
  } finally {
    stage.dispose(); load.mockRestore(); print.mockRestore();
  }
});

it('releases the Paper cast on a switch of figures and resumes only for Paper',async()=>{
  const scene=fixture();
  const load=vi.spyOn(Paint.prototype,'load').mockImplementation(()=>{});
  const board=prepareDecrees(scene);
  try {
    board.position(rules,pos);
    await vi.waitFor(()=>expect(board.stage).toBeDefined());
    scene.pixels={} as NonNullable<typeof scene.pixels>;
    board.position(rules,pos);
    expect(board.stage).toBeUndefined();
    expect(scene.boardGroup.getObjectByName('decree')).toBeUndefined();
    scene.pixels=undefined;
    board.position(rules,pos);
    await vi.waitFor(()=>expect(board.stage).toBeDefined());
  } finally {
    board.dispose(); load.mockRestore();
  }
});

it.each([true,false])('replaces the fallback on a restored Firewall only if the mark still applies (%s)', async active=>{
  const context=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['Firewall'],['Firewall']]});
  const before=context.fromFen('4k3/7p/8/8/8/8/P7/4K3 w - - 0 9');
  const move=context.legalMoves(before).find(m=>m.power==='firewall')!;
  const after=context.makeMove(before,move);
  const marks=boardStates(context,after);
  expect(marks.map(m=>m.kind)).toEqual(['firewall','firewall']);
  const scene=fixture(), refresh=vi.fn(), board=prepareDecrees(scene,refresh);
  const tex=new Texture();
  let uploaded:(()=>void)|undefined;
  const load=vi.spyOn(Paint.prototype,'load').mockImplementation((url,cb)=>{if (url===BASTION) uploaded=cb;});
  const get=vi.spyOn(Paint.prototype,'get').mockReturnValue(null);
  try {
    board.position(context,after);
    expect(board.states(marks)).toBe(marks);
    await vi.waitFor(()=>expect(uploaded).toBeDefined());
    if (!active) board.states([]);
    expect(refresh).not.toHaveBeenCalled();
    get.mockReturnValue(tex);
    uploaded!();
    if (active) expect(refresh).toHaveBeenCalledWith([]);
    else expect(refresh).not.toHaveBeenCalled();
  } finally {
    board.dispose(); tex.dispose(); load.mockRestore(); get.mockRestore();
  }
});

it('reads one resting outline per side and type for direct taps, without starting recoil or drawing',()=>{
  const context=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['EarthQuake'],['Firewall']]});
  const before=context.fromFen('4k3/6pp/8/8/8/8/PP6/4K3 w - - 0 9');
  const scene=fixture(), queue:Array<()=>void>=[], read:number[]=[], recoil=vi.fn();
  const load=vi.spyOn(Paint.prototype,'load').mockImplementation(()=>{});
  vi.stubGlobal('requestIdleCallback',(callback:()=>void)=>queue.push(callback));
  vi.stubGlobal('document',{hidden:false});
  Object.assign(scene,{isPhone:true,getPiece:(sq:number)=>({
    prepareMask(){read.push(before.board[sq]);},prepareRecoil:recoil,
  })});
  const stage=new Stage(scene);
  try {
    stage.position(context,before);
    stage.position(context,before);
    expect(queue).toHaveLength(1);
    const draws=vi.mocked(scene.requestRender).mock.calls.length;
    while (queue.length) queue.shift()!();
    expect(read).toHaveLength(4);
    expect(new Set(read)).toEqual(new Set(before.board.filter(Boolean)));
    expect(recoil).not.toHaveBeenCalled();
    expect(scene.requestRender).toHaveBeenCalledTimes(draws);
  } finally {
    stage.dispose(); load.mockRestore(); vi.unstubAllGlobals();
  }
});

it('paces both parts of Rally and releases the stride immediately on Undo',()=>{
  const context=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['Rally'],['Rally']]});
  const before=context.fromFen('4k3/6pp/8/8/8/8/PP6/4K3 w - - 0 9');
  const first=context.legalMoves(before).find(m=>m.power==='rally' && m.from===sq('a2'))!;
  const next=context.makeMove(before,first);
  const second=context.legalMoves(next).find(m=>m.from===sq('b2'))!;
  const scene=fixture();
  const load=vi.spyOn(Paint.prototype,'load').mockImplementation(()=>{});
  const stage=new Stage(scene);
  try {
    stage.position(context,before);
    expect(stage.walkPace).toBeUndefined();
    const firstBeat=stage.begin(before,first,1)!;
    const walk=stage.walkPace!;
    expect(walk).toBeGreaterThan(0);
    expect(walk).toBeLessThan(1);
    stage.position(context,next);
    const handoff=stage.begin(next,second,1)!;
    expect(handoff.lead).toBeLessThan(firstBeat.lead*.6);
    expect(stage.walkPace).toBeCloseTo(walk*.6);
    stage.position(context,next);
    expect(stage.walkPace).toBeUndefined();
    expect(stage.acting).toBe(false);
  } finally {
    stage.dispose(); load.mockRestore();
  }
});

it('opens the reflection only for Mirror, then gives the copied card its own gesture',()=>{
  const context=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['MirrorB','Freeze','March','FireStarter'],[]]});
  const before=context.fromFen('r1bqk2r/pp1o1ppp/4p3/3pn3/P2P4/2N1P3/PPO2PPP/R2QK2R w - - 0 9');
  const legal=context.legalMoves(before);
  const load=vi.spyOn(Paint.prototype,'load').mockImplementation(()=>{});
  const glass=vi.spyOn(Prints.prototype,'reflection');
  const scene=fixture();
  let tick=(_dt:number)=>false;
  Object.assign(scene,{setTileLift:vi.fn(),registerTick:(fn:typeof tick)=>{tick=fn;return ()=>{};}});
  try {
    for (const power of ['freeze','march','firestarter']) {
      const move=legal.find(m=>m.power===power && !m.via)!;
      const copy=legal.find(m=>m.power===power && m.via==='mirrorb' && m.from===move.from && m.to===move.to)!;
      expect(copy,power).toBeDefined();
      const start=(action:typeof move)=>{
        const stage=new Stage(scene);
        try {
          stage.position(context,before);
          const cast=stage.begin(before,action,1)!;
          expect(!!cast.stride).toBe(power==='march');
          tick(.21);
          stage.skip();
          expect(stage.acting).toBe(false);
          return cast.lead;
        } finally {stage.dispose();}
      };
      glass.mockClear();
      const lead=start(move);
      expect(glass).not.toHaveBeenCalled();
      if (power==='march') expect(lead).toBe(0);
      else expect(lead).toBeGreaterThan(0);
      expect(start(copy)).toBe(lead+GLASS);
      expect(glass).toHaveBeenCalledOnce();
    }
    expect(load).toHaveBeenCalledWith('/ui/cards/mirrorb.webp');
    expect(load).toHaveBeenCalledWith('/ui/cards/firestarter.webp');
    expect(load).not.toHaveBeenCalledWith('/ui/decree/dawn.webp',undefined);
  } finally {load.mockRestore();glass.mockRestore();}
});
