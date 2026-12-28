/** A signed-in device records only full Bot games which start with a confirmed account. */
import { savedGame } from '../screen/save';
import type { Game } from '../game';
import { toFen } from '../rules/setup';
import type { AccountData } from './data';
import type { SoloRecord } from '../match/archive-format';
import { beginSolo, ReplayNeedsReview, ReplayStorageError, soloArchive, type Completion } from './match-archive';
import type { archiveClient } from '../online/client';
import { PROFILE, savedStamp, uuid, type DeviceSave, type Stamp, type Start } from './recording-stamp';
export { savedStamp, stampSave, type DeviceSave, type Stamp } from './recording-stamp';

type Store = Pick<Storage,'getItem'|'setItem'|'removeItem'|'key'|'length'>;
type Status = 'saved' | 'waiting' | 'storage' | 'incompatible';
export type SessionRecorder = Awaited<ReturnType<typeof recordingSession>>;

export async function recordingSession(options: {
  owner: string; data: Pick<AccountData,'write'>; store: Store; signal: AbortSignal;
  client: Pick<ReturnType<typeof archiveClient>,'saveSolo'>;
  changed?: (state: Status) => void; events?: Pick<EventTarget,'addEventListener'>;
}) {
  const { owner,data,store,signal,client,events } = options;
  const key = PROFILE+owner, receipt = 'kingdown.replay-last.'+owner;
  /** The matches of this device that the account has, the newest last. As many as the shelf of the device holds (interface/play/shelf/matches.ts). */
  const sent = (): string[] => { try { const ids: unknown = JSON.parse(store.getItem(receipt) ?? '[]'); return Array.isArray(ids) ? ids : []; } catch { return []; } };
  const profile = await data.write(() => {
    signal.throwIfAborted();
    const existing = store.getItem(key);
    if (existing && uuid.test(existing)) return existing;
    const id = crypto.randomUUID();
    store.setItem(key,id);
    return id;
  });
  signal.throwIfAborted();
  const tell = (state: Status) => { if (!signal.aborted) options.changed?.(state); };
  const send = async (user:string,record:SoloRecord,live:AbortSignal) => {
    const ack = await client.saveSolo(user,record,live);
    if (ack.id === record.id && ack.status === 'stored') await data.write(() => {
      live.throwIfAborted();
      // This avoids a redundant upload when the last result card opens again.
      // A full device must still be able to clear an acknowledged pending game.
      try { store.setItem(receipt,JSON.stringify([...sent().filter(id => id !== record.id),record.id].slice(-120))); } catch { /* The server handles a retry by ID. */ }
    });
    return ack;
  };
  const queue = soloArchive(owner,data,store,signal,send);
  // If the device is full, try the network directly. Keep unsent games in this
  // session for the next reconnect. Closing the tab can still lose a memory copy.
  const overflow = new Map<string,SoloRecord>();
  signal.addEventListener('abort',() => overflow.clear(),{once:true});
  // A connection can stay online while the service is temporarily busy. After
  // the client's short retries, stagger three more attempts across open tabs.
  // Never retry a closed route, a rejected record or a changed identity here.
  let delayed:ReturnType<typeof setTimeout> | undefined, attempts=0;
  function cancelRetry() {
    if (delayed !== undefined) clearTimeout(delayed);
    delayed=undefined;
  }
  signal.addEventListener('abort',cancelRetry,{once:true});
  function retryLater(error:unknown) {
    if (!events || signal.aborted) return;
    const status=(error as {status?:number}|null)?.status;
    if (status && [401,403,404].includes(status)) { cancelRetry(); return; }
    const transient=status ? status>=500 : error instanceof TypeError || (error instanceof Error && error.name==='TimeoutError');
    if (!transient || delayed!==undefined || attempts>=3 || globalThis.navigator?.onLine===false) return;
    const ms=12000 * 2 ** attempts++ * (1 + Math.random()/2);
    delayed=setTimeout(()=>{ delayed=undefined; void flush(); },ms);
  }
  let sending: Promise<void> | undefined;
  async function sendOverflow() {
    for (const [id,record] of overflow) {
      await data.write(() => signal.throwIfAborted());
      const ack = await send(owner,record,signal);
      signal.throwIfAborted();
      if (ack.id !== id || ack.status !== 'stored') throw new Error('Missing receipt.');
      overflow.delete(id);
      tell('saved');
    }
  }
  function retryOverflow() {
    return sending ??= sendOverflow().finally(() => { sending = undefined; });
  }
  function begin({seat,level}: Start): Stamp | undefined {
    if (signal.aborted) return;
    const ticket = beginSolo(owner)!;
    return { id:ticket.id,profile,version:1,seat,level };
  }
  async function flush() {
    if (signal.aborted) return;
    if (overflow.size) {
      try { await retryOverflow(); }
      catch (error) { retryLater(error); tell('storage'); }
    }
    try {
      const n = await queue.flush();
      if (!overflow.size) { cancelRetry(); attempts=0; }
      if (n) tell('saved');
      return n;
    } catch (error) {
      retryLater(error);
      tell(error instanceof ReplayNeedsReview ? 'incompatible' : 'waiting');
    }
  }
  async function finish(stamp: Stamp, game: Game) {
    if (!stamp.finish || stamp.profile !== profile || !uuid.test(stamp.id)) return false;
    if (stamp.finalFen !== toFen(game.pos)) { tell('incompatible'); return false; }
    const { ending,finishedMs,playedMs } = stamp.finish;
    const completion: Completion = { game,seat:stamp.seat,level:stamp.level,ending,finishedMs,playedMs,
      scope:'full',retry:false,staged:false };
    try {
      if (sent().includes(stamp.id)) return true;
      const stored = await queue.enqueue({owner,id:stamp.id},completion);
      if (!stored) { tell('incompatible'); return false; }
      void flush();
      return true;
    } catch (error) {
      if (error instanceof ReplayNeedsReview) { tell('incompatible'); return false; }
      if (error instanceof ReplayStorageError && !signal.aborted) {
        if (!overflow.has(stamp.id)) overflow.set(stamp.id,error.record);
        try {
          await retryOverflow();
          if (!signal.aborted && !overflow.has(stamp.id)) return true;
        } catch (cause) { retryLater(cause); }
      }
      tell('storage');
      return false;
    }
  }
  async function recover() {
    if (signal.aborted) return;
    try {
      const save: DeviceSave | null = JSON.parse(store.getItem('kingdown.save') ?? 'null');
      const stamp = savedStamp(save);
      if (save && stamp?.profile === profile && stamp.finish && !save.staged && !save.chain &&
        !overflow.has(stamp.id) && !sent().includes(stamp.id) && !await queue.pending(stamp.id)) {
        const game = savedGame(save);
        if (game.history.length === save.moves.length) await finish(stamp,game);
        else tell('incompatible');
      }
    } catch { tell('incompatible'); }
    return flush();
  }
  // A network change can arrive while the last failed request is still in flight.
  // Let it settle before deciding which games still need to go.
  events?.addEventListener('online', () => { void flush().then(recover); }, {signal});
  return {owner,begin,finish,recover,flush,sent,owns:(stamp:Stamp) => stamp.profile === profile && !signal.aborted};
}
