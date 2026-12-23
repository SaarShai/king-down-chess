import { expect, it, vi } from 'vitest';
import { Group } from 'three';
import { GameRules } from '../../../game-rules';
import { parseSq as sq } from '../../../rules/engine';
import { POWERS_BALANCED } from '../../../rules/rules';
import { boardStates } from '../../effects/states';
import type { PaperBoardScene } from '../PaperBoardScene';
import { Quake, surge } from './Quake';
import { garrison } from './Firewall';

const rules=new GameRules({...POWERS_BALANCED,kings:[null,null],hands:[['EarthQuake','Firewall'],['EarthQuake','Firewall']]});
const fen='r1bqk2r/pp3ppp/8/3ppn2/3PO3/3S1A2/PP3PPP/R2QK2R w - - 0 9';

it('starts all the pushes at a given distance together, including on a flipped board',()=>{
  const centre=sq('e4'),onFile=surge(centre,sq('e5')),corner=surge(centre,sq('d3'));
  expect(corner.delay).toBeGreaterThan(onFile.delay);
  expect(corner.hop).toBeGreaterThan(onFile.hop);
  expect(surge(centre,sq('f5'))).toEqual(corner);
  expect(surge(63-centre,63-sq('d3'))).toEqual(corner);
});

it('returns exactly the lifted tiles and the rider when the wave is skipped',()=>{
  const before=rules.fromFen(fen);
  const play=rules.legalMoves(before).find(m=>m.power==='quake' && m.from===sq('e4'))!;
  expect(play.pushes).toHaveLength(5);
  const actor={root:new Group(),hingeGroup:new Group()};
  actor.hingeGroup.position.y=.082;
  const carryTile=vi.fn(),pulseTileDip=vi.fn();
  const scene={flipped:false,carryTile,getPiece:()=>actor,getTileLift:()=>0,pulseTileDip} as unknown as PaperBoardScene;
  const quake=new Quake(scene,play);
  quake.wave(143);
  expect(actor.hingeGroup.position.y).toBeGreaterThan(.6);
  const squares=[play.from,...play.pushes!.map(p=>p.from)];
  expect(carryTile.mock.calls.map(args=>args[0])).toEqual(squares);
  quake.settle(); quake.settle();
  expect(actor.hingeGroup.position.y).toBe(.082);
  expect(carryTile.mock.calls.slice(squares.length)).toEqual(squares.map(square=>[square]));
  expect(pulseTileDip).not.toHaveBeenCalled();
});

it('does not conjure a rider over an empty epicentre and lands every displaced piece just once',()=>{
  const before=rules.fromFen(fen.replace('PO','P1'));
  const play=rules.legalMoves(before).find(m=>m.power==='quake' && m.from===sq('e4'))!;
  const pulseTileDip=vi.fn();
  const scene={flipped:true,carryTile:vi.fn(),getPiece:()=>undefined,getTileLift:()=>0,pulseTileDip} as unknown as PaperBoardScene;
  const earthquake=new Quake(scene,play);
  earthquake.wave(125); earthquake.wave(552); earthquake.wave(560);
  expect(pulseTileDip.mock.calls.map(call=>call[0])).toEqual(play.pushes!.map(p=>p.to));
});

it.each(['w','b'])('protects only the army the actual Firewall mark covers, with the king first (%s)',turn=>{
  const before=rules.fromFen(fen.replace(' w ',' '+turn+' '));
  const move=rules.legalMoves(before).find(m=>m.power==='firewall')!;
  const protectedPieces=garrison(before,move.from);
  const states=boardStates(rules,rules.makeMove(before,move)).filter(s=>s.kind==='firewall');
  expect(protectedPieces.map(p=>p.square)).toEqual(states.map(s=>s.sq));
  expect(protectedPieces.filter(p=>p.arrival===0)).toEqual([{square:move.from,arrival:0}]);
});
