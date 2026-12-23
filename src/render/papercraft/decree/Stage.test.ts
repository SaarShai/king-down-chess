import { expect, it, vi } from 'vitest';
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Texture } from 'three';
import { GameRules } from '../../../game-rules';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import type { PaperBoardScene } from '../PaperBoardScene';
import { squareToWorld, TILE_SIZE } from '../types';
import { prepareDecrees } from './load';
import { Paint, Prints } from './Paint';
import { Stage } from './Stage';

const rules=new GameRules({...POWERS_BALANCED,kings:[{king:'Shadow',power:'DeathTouch'},null]});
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
