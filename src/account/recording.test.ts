import { describe,expect,it,vi } from 'vitest';
import { Game } from '../game';
import { gameConfig } from '../rules/game-config';
import { DraftTurn } from '../interface/play/turn';
import { snapshot } from '../interface/play/saved';
import { savedGame } from '../screen/save';
import { readSolo,verifySolo } from '../match/archive-validate';
import type { SoloRecord } from '../match/archive-format';
import { accountData } from './data';
import { clearDeletedAccount } from './local';
import { readLocal } from './sync';
import { recordingSession,savedStamp,stampSave,type DeviceSave } from './recording';

function setup() {
 const map = new Map<string,string>();
 const store = {
  getItem:(key:string)=>map.get(key)??null,
  setItem:(key:string,value:string)=>{map.set(key,value);},
  removeItem:(key:string)=>{map.delete(key);},
  get length(){return map.size;},key:(i:number)=>[...map.keys()][i]??null,
 };
 const events = new EventTarget(), changed = vi.fn();
 const saveSolo = vi.fn(async (_owner:string,m:SoloRecord,_signal?:AbortSignal) => ({id:m.id,status:'stored' as const}));
 const open = async (owner='a',abort=new AbortController()) =>
   recordingSession({owner,store,data:accountData(owner,store),client:{saveSolo},signal:abort.signal,events,changed});
 const game = new Game('RNBQKBNR',gameConfig('play').rules('pieces',[null,null],[[],[]]));
 game.play(game.legal[0]);
 const snap = () => snapshot(new DraftTurn(game),0,0,3210);
 return {open,store,events,saveSolo,game,snap,changed,map};
}
const start = {seat:0,level:'club'} as const;
describe('signed-in solo recording',()=>{
 it('uses a new identity only at the start and recovers a finished save after a tab closes', async ()=>{
  const {open,store,game,snap,saveSolo}=setup();
  const signal=new AbortController(),first=await open('a',signal),ticket=first.begin(start)!;
  const state=snap();
  state.resigned=null;
  expect(stampSave(state,ticket,game,false,false)).toBeUndefined();
  store.setItem('kingdown.save',JSON.stringify(state));
  expect(readLocal(store).saved_game).not.toHaveProperty('archive');
  expect(JSON.stringify(state)).not.toContain('"owner"');
  const resumed:DeviceSave=JSON.parse(store.getItem('kingdown.save')!);
  const live=savedGame(resumed);
  const finish=snap();
  const stamp=stampSave(finish,savedStamp(resumed),live,false,false)!;
  expect(stamp.id).toBe(ticket.id);
  store.setItem('kingdown.save',JSON.stringify(finish));
  signal.abort();
  const other=await open('b');
  await other.recover();
  expect(saveSolo).not.toHaveBeenCalled();
  const next=await open();
  await next.recover();
  await next.recover();
  expect(saveSolo).toHaveBeenCalledTimes(1);
  const [user,payload]=saveSolo.mock.calls[0];
  expect(user).toBe('a');
  expect(payload).toMatchObject({id:ticket.id,ending:'resigned',playedMs:3210});
  expect(payload).not.toHaveProperty('profile');
  expect((await verifySolo(readSolo(payload))).result).toBe('lost');
  expect(next.begin(start)?.id).not.toBe(ticket.id);
 });
 it('drains a failed offline save on reconnect without sending it to the next account', async ()=>{
  const {open,store,game,snap,saveSolo,events,changed}=setup();
  const live=await open();
  const save=snap(), stamp=stampSave(save,live.begin(start),game,false,false)!;
  store.setItem('kingdown.save',JSON.stringify(save));
  saveSolo.mockRejectedValueOnce(new Error('offline'));
  expect(await live.finish(stamp,game)).toBe(true);
  await vi.waitFor(()=>expect(changed).toHaveBeenCalledWith('waiting'));
  const other=await open('b');
  expect(await other.finish(stamp,game)).toBe(false);
  events.dispatchEvent(new Event('online'));
  await vi.waitFor(()=>expect(changed).toHaveBeenCalledWith('saved'));
  expect(saveSolo.mock.calls.map(([owner,s])=>[owner,s.id])).toEqual([['a',stamp.id],['a',stamp.id]]);
  expect(store.getItem('kingdown.pending-replay.a.'+stamp.id)).toBeNull();
 });
 it('does not adopt an unsigned game, open turn, staged move, retry or damaged result', async ()=>{
  const {open,game,snap,saveSolo,store,changed}=setup();
  const live=await open();
  expect(stampSave(snap(),undefined,game,false,false)).toBeUndefined();
  expect(stampSave({...snap(),staged:1},live.begin(start),game,false,false)).toBeUndefined();
  expect(stampSave(snap(),live.begin(start),game,false,true)).toBeUndefined();
  const bad=snap();
  stampSave(bad,live.begin(start),game,false,false);
  bad.moves.push('not a move');
  store.setItem('kingdown.save',JSON.stringify(bad));
  await live.recover();
  expect(changed).toHaveBeenCalledWith('incompatible');
  expect(saveSolo).not.toHaveBeenCalled();
  // A different but fully legal last move is still a different game.
  changed.mockClear();
  const other=new Game('RNBQKBNR',gameConfig('play').rules('pieces',[null,null],[[],[]]));
  other.play(other.legal[1]);
  bad.moves=[other.history[0].lan];
  store.setItem('kingdown.save',JSON.stringify(bad));
  await live.recover();
  expect(changed).toHaveBeenCalledWith('incompatible');
  expect(saveSolo).not.toHaveBeenCalled();
 });
 it('can send a finish when there is no room for a second local copy',async()=>{
  const {open,store,game,snap,saveSolo,changed}=setup();
  const live=await open();
  const stamp=stampSave(snap(),live.begin(start),game,false,false)!;
  store.setItem=()=>{throw new Error('full');};
  expect(await live.finish(stamp,game)).toBe(true);
  expect(saveSolo).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledWith('saved');
 });
 it('reports full storage, then recovers the identical match and removes account references at deletion',async()=>{
  const {open,game,snap,saveSolo,store,changed,map}=setup();
  const live=await open();
  const save=snap(), stamp=stampSave(save,live.begin(start),game,false,false)!;
  store.setItem('kingdown.save',JSON.stringify(save));
  const write=store.setItem;
  store.setItem=()=>{throw new Error('full');};
  saveSolo.mockRejectedValueOnce(new Error('offline'));
  expect(await live.finish(stamp,game)).toBe(false);
  expect(changed).toHaveBeenCalledWith('storage');
  store.setItem=write;
  await live.recover();
  expect(saveSolo.mock.calls.map(([,m])=>m.id)).toEqual([stamp.id,stamp.id]);
  await accountData('a',store).close(()=>clearDeletedAccount(store,'a'));
  expect([...map.keys()].some(k=>k.includes('replay'))).toBe(false);
  expect(store.getItem('kingdown.save')).toBeNull();
  await expect(open()).rejects.toThrow();
  expect(await live.finish(stamp,game)).toBe(false);
  expect(saveSolo).toHaveBeenCalledTimes(2);
 });
 it('keeps a guest game or another account game when the first owner leaves',async()=>{
  for(const guest of [true,false]){
   const {open,store,game,snap}=setup();
   await open();
   const other=await open('b');
   const state=snap();
   if (!guest) stampSave(state,other.begin(start),game,false,false);
   store.setItem('kingdown.save',JSON.stringify(state));
   await accountData('a',store).close(()=>clearDeletedAccount(store,'a'));
   expect(store.getItem('kingdown.save')).toBe(JSON.stringify(state));
  }
 });
 it('recovers a network change during the last attempt even after the next game starts',async()=>{
  const {open,store,game,snap,saveSolo,events,changed}=setup();
  const live=await open();
  let fail!:()=>void;
  const pending=new Promise<never>((_,reject)=>{fail=()=>reject(new Error('offline'));});
  saveSolo.mockImplementationOnce(()=>pending);
  const stamp=stampSave(snap(),live.begin(start),game,false,false)!;
  expect(await live.finish(stamp,game)).toBe(true);
  await vi.waitFor(()=>expect(saveSolo).toHaveBeenCalledTimes(1));
  store.setItem('kingdown.save',JSON.stringify({...snap(),resigned:null}));
  events.dispatchEvent(new Event('online'));
  fail();
  await vi.waitFor(()=>expect(changed).toHaveBeenCalledWith('saved'));
  expect(saveSolo.mock.calls.map(([,m])=>m.id)).toEqual([stamp.id,stamp.id]);
 });
 it('retries a busy service without a new game or network change, with the original match ID',async()=>{
  vi.useFakeTimers();
  try {
   const {open,store,game,snap,saveSolo}=setup();
   const live=await open();
   const stamp=stampSave(snap(),live.begin(start),game,false,false)!;
   saveSolo.mockRejectedValueOnce(Object.assign(new Error('busy'),{status:503}));
   expect(await live.finish(stamp,game)).toBe(true);
   await live.flush();
   expect(saveSolo).toHaveBeenCalledTimes(1);
   const key='kingdown.pending-replay.a.'+stamp.id;
   expect(store.getItem(key)).not.toBeNull();
   await vi.advanceTimersByTimeAsync(20000);
   expect(saveSolo.mock.calls.map(([owner,m])=>[owner,m.id])).toEqual([['a',stamp.id],['a',stamp.id]]);
   expect(store.getItem(key)).toBeNull();
   expect(vi.getTimerCount()).toBe(0);
  } finally {vi.useRealTimers();}
 });
 it('stops background attempts at sign-out, on rollback and after repeated failures',async()=>{
  vi.useFakeTimers();
  try {
   for(const mode of ['expiry','disabled','unavailable']){
    const {open,store,game,snap,saveSolo}=setup(),life=new AbortController();
    const live=await open('a',life);
    const stamp=stampSave(snap(),live.begin(start),game,false,false)!;
    saveSolo.mockRejectedValue(Object.assign(new Error('waiting'),{status:mode==='disabled'?404:503}));
    expect(await live.finish(stamp,game)).toBe(true);
    await live.flush();
    if(mode==='expiry')life.abort();
    await vi.advanceTimersByTimeAsync(600000);
    expect(saveSolo).toHaveBeenCalledTimes(mode==='unavailable'?4:1);
    expect(store.getItem('kingdown.pending-replay.a.'+stamp.id)).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
   }
  } finally {vi.useRealTimers();}
 });
});
