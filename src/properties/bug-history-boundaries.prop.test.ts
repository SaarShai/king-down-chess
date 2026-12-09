import { afterEach, expect, it, vi } from 'vitest';
import { GameService } from '../match/service';
import type { PostgresMatchStore } from '../match/store';
import * as pieces from '../rules/engine';
import { createScene } from '../render/painted/scene.mjs';
import { wireFen } from '../rules/wire-fen';

afterEach(() => vi.unstubAllGlobals());

it('BF-08 rejects stale draft revisions and wrong seats before opening or saving a match', async () => {
  const actors = ['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
  const engine = 'sha256:'+'a'.repeat(64), id = '33333333-3333-4333-8333-333333333333';
  const load = vi.fn(), transaction = vi.fn(), save = vi.fn();
  const service = new GameService({load,transaction,save} as unknown as PostgresMatchStore);
  for (const turn of [0,1]) for (const revision of [1,9,998]) {
    const game = {id,kind:'casual',status:'playing',turn,revision,engine_fingerprint:engine,state:JSON.stringify({engine}),
      snapshot:{turn,status:'playing',revision},players:actors.map((user_id,seat)=>({seat,user_id,computer:false}))};
    load.mockResolvedValue(game);
    for (const [seat,expected,code] of [[turn,revision-1,'STALE_REVISION'],[1-turn,revision,'WRONG_TURN']] as const) {
      await expect(service.previewDraft(actors[seat],id,{expected_revision:expected,engine_fingerprint:engine,actions:[]}))
        .rejects.toMatchObject({code});
    }
    expect(game.revision).toBe(revision);
  }
  expect(transaction).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('BF-09 maps every painted square and its center back to the same square in either orientation', () => {
  const canvas = () => ({getContext:()=>({}),width:960,height:960}) as unknown as HTMLCanvasElement;
  vi.stubGlobal('Image',class {});
  vi.stubGlobal('cancelAnimationFrame',()=>{});
  vi.stubGlobal('document',{createElement:canvas});
  const scene = createScene({canvas:canvas(),pieces});
  try {
    for (const flipped of [false,true]) {
      scene.setFlipped(flipped);
      for (let sq=0; sq<64; sq++) {
        const point = scene.foot(sq), cell = scene.cell(sq);
        expect(scene.squareAt(point.x,point.y-40)).toBe(sq);
        expect(cell).toEqual({row:flipped ? sq>>3 : 7-(sq>>3),col:flipped ? 7-(sq&7) : sq&7});
      }
    }
  } finally { scene.dispose(); }
});

it('BF-10 removes only the action count for old clients in every position-token ordering', () => {
  const base = '4k3/8/8/8/8/8/8/4K3 b K e3 0 1';
  for (const extra of [[],['s'],['s','g1.0'],['ma7w','s','g1.0']]) for (const count of [0,1,12,1000]) {
    const expected = base+(extra.length ? ' '+extra.join('/') : '');
    for (let i=0; i<=extra.length; i++) {
      const tokens = [...extra]; tokens.splice(i,0,'p'+count);
      expect(wireFen(base+' '+tokens.join('/'))).toBe(expected);
      expect(wireFen(expected)).toBe(expected);
    }
  }
});
