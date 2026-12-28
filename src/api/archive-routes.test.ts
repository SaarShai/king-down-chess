/** Exercise the real request handler without opening a port or contacting an account service. */
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, it, expect, vi } from 'vitest';
import { ARCHIVE_OPERATIONS, ARCHIVE_BODY, archiveRoutes } from './archive-routes';
import type { PostgresMatchStore } from '../match/store';
import { createApiHandler, type ApiOptions } from './http';
import { createAdmission } from './admission';

const actor = randomUUID(), other = randomUUID(), path = '/api/me/archive';
function testHost(enabled: boolean | 'partial' = true) {
 const charge = vi.fn(), currentUser = vi.fn();
 const store = { transaction: async (run: (client:unknown)=>Promise<unknown>) => run({
   query: async (sql:string, args:unknown[]) => {
     if (sql.includes('set_config')) return {rows:[{installed:true}]};
     await charge(...args);
     return {rowCount:1};
   },
 }) };
 const handle = createApiHandler({
   games: {}, accounts: { store }, safety: {},
   players:{settings:async()=>({}),profile:async()=>({handle:null,icon:null})},
   publicOrigin: 'https://game.example', operations: new Set<string>(['GET /api/me/settings',...(enabled === 'partial'
     ? ARCHIVE_OPERATIONS.slice(0, -1) : enabled ? ARCHIVE_OPERATIONS : ['GET /api/status'])]),
   webAccountAccess: async () => ({ enabled:true, expiresAt:performance.now()+5000 }),
   verify: async () => actor, admit: createAdmission(), currentUser,
 } as unknown as ApiOptions);
 let response:unknown;
 async function call(url: string, method = 'GET', body?: unknown, signed = true) {
   const headers: Record<string,string> = { host:'game.example', 'content-type':'application/json' };
   if (signed) headers.authorization = 'Bearer test';
   const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
   const req = Object.assign(stream, { url, method, headers, socket: { remoteAddress:'127.0.0.1' } });
   let status = 0;
   const res = { setHeader: vi.fn(), hasHeader: () => false, writeHead: (value: number) => { status = value; },
     end: (text?:string) => {response=text ? JSON.parse(text) : undefined;} };
   await handle(req as unknown as IncomingMessage, res as unknown as ServerResponse);
   expect(res.setHeader).toHaveBeenCalledWith('Cache-Control','no-store');
   return status;
 }
 return { call, charge, currentUser, reply:()=>response };
}
describe('archive operations', () => {
 it('offers recording only to a confirmed account when every operation is ready',async()=>{
   for(const state of [false,'partial',true] as const){
     const host=testHost(state);
     expect(await host.call('/api/me/settings','GET',undefined,false)).toBe(401);
     expect(host.reply()).not.toHaveProperty('archiveVersion');
     expect(await host.call('/api/me/settings')).toBe(200);
     expect(host.reply()).toEqual({settings:{},me:{handle:null,icon:null},...(state===true&&{archiveVersion:1})});
   }
 });
 it('serves the weighted lifetime rate from all groups without using the visible history list', async () => {
   const groups = [
     {kind:'friend',level:null,rival:null,won:1,lost:0,drawn:0},
     {kind:'random',level:null,rival:null,won:0,lost:2,drawn:1},
     {kind:'solo',level:'club',rival:null,won:1,lost:0,drawn:0},
   ];
   const query = vi.fn(async (sql:string, params:string[]) => {
     expect(params).toEqual([actor]);
     if (sql.includes('set_config')) return { rows: [] };
     expect(sql).not.toMatch(/match_archive_hidden|limit |\.moves|\.frames|\.state|\.input|\.ended_at/i);
     return { rows:groups };
   });
   const store = {transaction:(fn:(db:{query:typeof query})=>Promise<unknown>)=>fn({query})} as unknown as PostgresMatchStore;
   const stats = archiveRoutes(store, q=>Object.fromEntries(q))['GET /api/me/archive/totals'];
   const result = await stats(actor,'',undefined,new URLSearchParams('source=online'));
   expect(result).toEqual({source:'online',crowns:[],lifetime:{won:2,lost:2,drawn:1,played:5,winRate:0.4},
     againstPeople:{won:1,lost:2,drawn:1,played:4,winRate:0.25},groups});
   expect(query).toHaveBeenCalledTimes(2);
 });
 it('is off in the existing service and requires an account for every operation when enabled', async () => {
   const closed = testHost(false), active = testHost();
   for (const key of ARCHIVE_OPERATIONS) {
     const [method, route] = key.split(' '), url = route.replace(':id', other);
     expect(await closed.call(url,method)).toBe(404);
     expect(await active.call(url,method,undefined,false)).toBe(401);
   }
   expect(await testHost('partial').call(path, 'POST')).toBe(404);
 });
 it('binds upload and hiding to the account before any replay or storage', async () => {
   const { call, charge } = testHost();
   expect(await call(path, 'POST', { owner:other,match:{} })).toBe(403);
   expect(await call(path + '/' + other + '/hide?source=device', 'POST', { owner:other })).toBe(403);
   expect(await call(path + '/' + other + '?source=device', 'DELETE', { owner:actor })).toBe(405);
   expect(charge).not.toHaveBeenCalled();
   expect(await call(path, 'POST', { owner:actor,match:{result:'won'} })).toBe(400);
   expect(charge).toHaveBeenCalledOnce();
   expect(charge).toHaveBeenCalledWith(actor, 'upload', 0);
 });
 it('checks the body limit, owner, route and cursor without querying stored data', async () => {
   const { call } = testHost();
   expect(await call(path, 'POST', { data: 'x'.repeat(ARCHIVE_BODY) })).toBe(413);
   for (const arg of ['?source=device&owner=other','?source=device&before=bad','?source=device&source=online',
     '/' + other + '?source=device&id=other','/totals?source=unknown']) {
     expect(await call(path + arg)).toBe(400);
   }
 });
});

it('reserves capacity for live moves and releases the upload slot on failure', async () => {
 const {call,charge} = testHost();
 let release!: () => void;
 const pending = new Promise<void>(resolve => { release = resolve; });
 charge.mockImplementationOnce(() => pending);
 const first = call(path,'POST',{owner:actor,match:{}});
 await vi.waitFor(() => expect(charge).toHaveBeenCalledTimes(1));
 try {
   const overlapping = await Promise.all(Array.from({length:32},()=>call(path,'POST',{owner:actor,match:{}})));
   expect(overlapping.every(code=>code===503)).toBe(true);
   expect(charge).toHaveBeenCalledTimes(1);
 } finally { release(); }
 expect(await first).toBe(400);
 expect(await call(path,'POST',{owner:actor,match:{}})).toBe(400);
});

it('charges by replay length and sends a separate hide request', async () => {
 const {call,charge} = testHost();
 const batch = {owner:actor,match:{moves:Array(10000).fill('a')}};
 expect(await call(path,'POST',batch)).toBe(400);
 expect(charge).toHaveBeenCalledWith(actor,'upload',10000);
 expect(await call(path+'/bad/hide?source=device','POST',{owner:actor})).toBe(400);
 expect(charge).toHaveBeenLastCalledWith(actor,'hide',0);
});

it('reserves capacity for play before the account service confirms a write',async()=>{
 const {call,currentUser}=testHost();
 let resume!:()=>void;
 const waiting=new Promise<void>(resolve=>{resume=resolve;});
 currentUser.mockImplementationOnce(()=>waiting);
 const first=call(path,'POST',{owner:actor,match:{}});
 await vi.waitFor(()=>expect(currentUser).toHaveBeenCalledOnce());
 try {
   const later=await Promise.all(Array.from({length:32},()=>call(path,'POST',{owner:actor,match:{}})));
   expect(later.every(code=>code===503)).toBe(true);
   expect(currentUser).toHaveBeenCalledOnce();
   // The other write reaches validation without waiting for the first one.
   expect(await call(path+'/bad/hide?source=device','POST',{owner:actor})).toBe(400);
 } finally { resume(); await first; }
 currentUser.mockRejectedValueOnce(new Error('Local verification unavailable'));
 expect(await call(path,'POST',{owner:actor,match:{}})).toBe(503);
 expect(await call(path,'POST',{owner:actor,match:{}})).toBe(400);
});
