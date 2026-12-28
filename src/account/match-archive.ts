/** Account-side boundary for the solo game's start and result. No sign-in, UI or game writes here. */
import { GameRules } from '../game-rules';
import type { Game } from '../game';
import type { AccountData } from './data';
import { replayReserve } from './replay-reserve';
import { moveNames, type Receipt, type SoloRecord } from '../match/archive-format';
import { toFen } from '../rules/setup';
import { canon } from './local';
import { possibleEnding, rulesOfRecord } from '../match/archive-rules';
import { editionOf } from '../rules/editions';
import { readingOf } from '../rules/readings';
import { isLineup } from '../rules/rules';

export type MatchTicket = { owner: string; id: string };
export type Completion = Pick<SoloRecord, 'seat' | 'level' | 'ending' | 'finishedMs' | 'playedMs'> & {
  game: Game;
  scope: 'full' | 'battle' | 'practice' | 'online';
  retry: boolean;
  staged: boolean;
};
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'key' | 'length' | 'removeItem'>;
type Send = (owner: string, match: SoloRecord, signal: AbortSignal) => Promise<Receipt>;

/** Assign once at the start. Keep the ticket with the device save on resume. Never adopt a guest match. */
export function beginSolo(owner: string | null): MatchTicket | null {
  return owner ? { owner, id: crypto.randomUUID() } : null;
}

/** Snapshot committed steps synchronously before the caller starts the next game. */
export function captureSolo(ticket: MatchTicket, end: Completion): SoloRecord | undefined {
  const { game, seat, level, ending, finishedMs } = end;
  if (end.scope !== 'full' || end.retry || end.staged || !game.history.length) return;
  if (!possibleEnding(game,seat,ending)) return;
  const first = toFen(game.history[0].pos), ranks = first.split(' ')[0].split('/');
  const rows: SoloRecord['rows'] = [ranks[7], ranks[0].toUpperCase()];
  if (!/^[A-Z]{8}$/.test(rows[0]) || !/^[a-z]{8}$/.test(ranks[0])
    || first !== ranks.join('/') + ' w - - 0 1' || ranks.slice(1, 7).join('/') !== 'pppppppp/8/8/8/8/PPPPPPPP') return;
  const { kings, hands } = game.rules, edition = editionOf(game);
  const start = { version: 2 as const, rows, kings: [kings[0], kings[1]] as SoloRecord['kings'], hand: [...hands[0]],
    reading: kings[0] || hands[0].length ? readingOf(game.rules) : null, promotion: isLineup(game.rules.promotionSet) ? 'lineup' as const : 'standard' as const };
  // The names must give exactly these rules. Never send a match that would replay as another one.
  if (start.reading === undefined || canon(game.rules) !== canon(new GameRules(rulesOfRecord({ ...start, reading: start.reading })).rules) || canon(hands[0]) !== canon(hands[1])) {
    throw new Error('The rules of this match have no name.');
  }
  const moves = game.history.map(({ pos, move, lan }, i) => {
    const legal = game.context.legalMoves(pos);
    const candidates = legal.filter(m => game.context.toLan(pos, m) === lan);
    if (candidates.length === 1) return lan;
    const chosen = candidates.find(m => canon(m) === canon(move)) ??
      candidates.find(m => toFen(game.context.makeMove(pos, m)) === toFen(game.positionAfter(i + 1)));
    if (!chosen) throw new Error('The replay has an unknown move.');
    return moveNames({ context: game.context, pos, legal })[legal.indexOf(chosen)];
  });
  return { ...start, reading: start.reading, ...(edition !== undefined && { edition }), id: ticket.id, seat, level, ending, finishedMs, ...(end.playedMs !== undefined && {playedMs:end.playedMs}), moves, finalFen: toFen(game.pos) };
}

// A change to the upload reader can retry the rejected records from an older reader.
const reader = 1;
type Pending = SoloRecord & { rejected?: { status: number; reader: number } };
export class ReplayNeedsReview extends Error {}
/** A full local store may still have an online path. Never use this fallback for a stale writer. */
export class ReplayStorageError extends Error {
  constructor(readonly record: SoloRecord, cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Cannot save the replay on this device.',{cause});
  }
}
function waitForAllowance(signal: AbortSignal) {
  return new Promise<void>((resolve,reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => { signal.removeEventListener('abort',abort); resolve(); }, 61000);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort',abort,{once:true});
  });
}

/** One durable item per owner and match. No receipt may remove another tab's version.
 * Call flush on sign-in, reconnect and after enqueue. Keep the session's original abort signal. */
export function soloArchive(owner: string, data: Pick<AccountData, 'write'>, store: StoragePort, signal: AbortSignal, send: Send, wait = waitForAllowance) {
  const prefix = 'kingdown.pending-replay.' + owner + '.';
  const reserve = replayReserve(owner);
  const locked = <T>(run: () => T) => data.write(() => { signal.throwIfAborted(); return run(); });
  let running: Promise<number> | undefined;
  let again = false;
  const enqueue = async (ticket: MatchTicket | null, end: Completion) => {
    if (!ticket || ticket.owner !== owner) return false;
    // A finished game belongs to the original ticket. Expiry stops the network,
    // but only account deletion or a stale account writer can prevent this local save.
    let record:SoloRecord|undefined;
    try { record = captureSolo(ticket, end); }
    catch (cause) { throw new ReplayNeedsReview('Cannot interpret this game.',{cause}); }
    if (!record) return false;
    const key = prefix + record.id, body = JSON.stringify(record);
    return data.write(async () => {
      let previous = store.getItem(key);
      if (previous === null) {
        try { store.setItem(key, body); }
        catch (error) {
          if (!reserve) throw new ReplayStorageError(record,error);
          try { previous = await reserve.insert(key,body); }
          catch { throw new ReplayStorageError(record,error); }
        }
      }
      if (previous !== null && previous !== body && canon({ ...JSON.parse(previous), rejected:undefined,
        finishedMs: record.finishedMs, playedMs: record.playedMs }) !== canon(record)) {
        throw new ReplayNeedsReview('Two different results have the same match ID.');
      }
      again = true;
      return true;
    });
  };
  async function drain() {
    let sent = 0, throttled = false;
    const failed = new Set<string>();
    do {
      again = false;
      const local = await locked(() => {
        const keys: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          if (key?.startsWith(prefix)) keys.push(key);
        }
        return keys.sort();
      });
      const keys = local.map(key => ({key,alternate:false}));
      if (reserve) {
        try {
          const extra = await locked(() => reserve.keys());
          keys.push(...extra.map(key => ({key,alternate:true})));
        } catch { signal.throwIfAborted(); /* A disabled second store must not block a normal upload. */ }
      }
      for (const {key,alternate} of keys) {
        if (failed.has(key)) continue;
        const raw = await locked(() => alternate ? reserve!.read(key) : store.getItem(key));
        if (!raw) continue;
        const replace = (next:string|null) => locked(() => {
          if (alternate) return reserve!.replace(key,raw,next);
          if (store.getItem(key) !== raw) return;
          if (next === null) store.removeItem(key);
          else store.setItem(key,next);
        });
        let pending: Pending;
        try { pending = JSON.parse(raw); }
        catch { failed.add(key); continue; }
        if (!pending?.id || pending.rejected?.reader === reader || key !== prefix + pending.id) { failed.add(key); continue; }
        const { rejected: _previous, ...record } = pending;
        signal.throwIfAborted();
        let receipt: Receipt;
        try { receipt = await send(owner, record, signal); }
        catch (error) {
          signal.throwIfAborted();
          // Keep rejected records for recovery. A single obsolete game must not starve later uploads.
          const { status = 0, code } = (error as { status?: number; code?: string } | null) ?? {};
          // Resume a long batch automatically. Two limits with no progress end the attempt.
          if (status === 429 && !throttled) {
            throttled = true;
            await wait(signal);
            again = true;
            break;
          }
          if (![400,409,413,422].includes(status)) throw error;
          throttled = false;
          failed.add(key);
          // An older server does not know the rules yet. The match stays as it is and goes again at the next visit.
          if (code === 'MATCH_INCOMPATIBLE') continue;
          try { await replace(JSON.stringify({ ...record, rejected:{ status, reader } })); }
          catch { signal.throwIfAborted(); /* The original stays intact when storage is full. */ }
          continue;
        }
        if (receipt?.id !== record.id || receipt.status !== 'stored') {
          failed.add(key); continue;
        }
        await replace(null);
        throttled = false;
        sent++;
      }
    } while (again);
    if (failed.size) throw new ReplayNeedsReview('Some matches still need a receipt.');
    return sent;
  }
  function flush() {
    if (!running) running = drain().finally(() => { running = undefined; });
    return running;
  }
  async function pending(id:string) {
    const key = prefix+id;
    if (await locked(() => store.getItem(key) !== null)) return true;
    if (!reserve) return false;
    try { return await locked(() => reserve.read(key)) !== null; }
    catch { signal.throwIfAborted(); return false; }
  }
  return { enqueue, flush, pending };
}
