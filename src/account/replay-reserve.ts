/** Additional space for the same pending record if localStorage reaches its limit.
 * Only the account queue and its deletion path use this store. No account metadata
 * or second copy of a normally saved result is required. */
const database = 'kingdown.replay-reserve';
const table = 'pending';

export interface ReplayReserve {
  keys(): Promise<string[]>;
  read(key: string): Promise<string | null>;
  insert(key: string, body: string): Promise<string | null>;
  replace(key: string, original: string, next: string | null): Promise<void>;
  clear(): Promise<void>;
}

export function replayReserve(owner: string): ReplayReserve | undefined {
  let factory: IDBFactory;
  try { factory = globalThis.indexedDB; } catch { return; }
  if (!factory || !globalThis.IDBKeyRange) return;
  const prefix = 'kingdown.pending-replay.' + owner + '.';
  const range = () => IDBKeyRange.bound(prefix,prefix+'\uffff');
  function transaction<T>(mode:IDBTransactionMode, work:(store:IDBObjectStore,done:(value:T)=>void)=>void) {
    return new Promise<T>((resolve,reject) => {
      const open = factory.open(database,1);
      let db:IDBDatabase | undefined, tx:IDBTransaction | undefined, complete=false, result:T;
      // A blocked browser database must not keep other account work waiting indefinitely.
      const timer = setTimeout(fail,2500);
      function fail() {
        if (complete) return;
        complete = true;
        clearTimeout(timer);
        try { tx?.abort(); } catch { /* Already finished. */ }
        db?.close();
        reject(new Error('Replay storage unavailable.'));
      }
      open.onerror = open.onblocked = fail;
      open.onupgradeneeded = () => {
        if (complete) { open.transaction?.abort(); return; }
        open.result.createObjectStore(table);
      };
      open.onsuccess = () => {
        db = open.result;
        if (complete) { db.close(); return; }
        db.onversionchange = () => db?.close();
        try {
          tx = db.transaction(table, mode);
          tx.onabort = tx.onerror = fail;
          tx.oncomplete = () => {
            clearTimeout(timer);
            complete = true;
            db?.close();
            resolve(result);
          };
          work(tx.objectStore(table), value => { result=value; });
        } catch { fail(); }
      };
    });
  }
  function guarded(key:string) {
    if (!key.startsWith(prefix)) throw new Error('The match belongs to another account.');
    return key;
  }
  return {
    keys: () => transaction<string[]>('readonly',(store,done) => {
      const req = store.getAllKeys(range());
      req.onsuccess = () => done(req.result.filter((key):key is string => typeof key === 'string' && key.startsWith(prefix)));
    }),
    read: key => transaction<string|null>('readonly',(store,done) => {
      const req = store.get(guarded(key));
      req.onsuccess = () => done(req.result ?? null);
    }),
    insert: (key,body) => transaction<string|null>('readwrite',(store,done) => {
      const req = store.get(guarded(key));
      req.onsuccess = () => {
        if (req.result === undefined) store.add(body,key);
        done(req.result ?? null);
      };
    }),
    replace: (key,original,next) => transaction<void>('readwrite',(store,done) => {
      const req = store.get(guarded(key));
      req.onsuccess = () => {
        if (req.result === original) {
          if (next === null) store.delete(key);
          else store.put(next,key);
        }
        done();
      };
    }),
    clear: () => transaction<void>('readwrite',(store,done) => { store.delete(range()); done(); }),
  };
}
