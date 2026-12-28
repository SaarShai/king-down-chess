/**
 * The online controller of a game against a person (docs/specs/people-controller; audit M11 and M14). No DOM: a
 * screen reads `state()`, calls the actions and redraws on each change. The turn source is the solo one (`DraftTurn`
 * on a `Game`); the server view stays the truth. Commands use the old page's durable receipt with the M12 fix, and
 * the engine identity (M3) decides whether the page engine may judge a turn alone.
 */
import { AccountDataClosed } from '../../account/data';
import { Game } from '../../game';
import { needsServerPreview, PAGE_ENGINE } from '../../account-game/engine-identity';
import type { Action, ErrorCode, JoinPreview, Opponent, View } from '../../match/protocol';
import { pollSince, runPoll, type PollView } from '../../plugin/poll';
import { boardActions } from '../../plugin/screens/board-model';
import type { Move, Position } from '../../rules/engine';
import type { DraftTurn } from '../play/turn';
import { defaultChoice, validateChoice } from '../../match/setup';
import { bindSeatKing, readSeatKing, seatKing } from './seat-king';
import { ObsoleteAction, faultOf, settled, type Fault, type InviteKey, type PeopleServer } from './server';
import { actionOf, ReceiptBusy, receiptOf, receiptStore, type LockManager, type Receipt } from './receipt';
import { listedDraft, localDraft, previewDraft, readableRules, lastTurnOf, playCommands, positionOf, replicaOf, draftPlan, restage, sameDraftTurn, turnActions, type DraftPlan, type ReceivedTurn } from './replica';

/** Each player has 3 draw offers in each game (`src/match/service.ts` DRAW_OFFERS). */
export const DRAW_OFFERS = 3;
/** The checks of an unsettled command before the player can discard it (M12). */
export const CHECKS_BEFORE_DISCARD = 2;
/** A read that fails this many times in a row shows the service line (`src/account-game/state.ts` failed-poll). */
export const READS_BEFORE_DOWN = 3;
const SEEN_MS = 30_000;

export type Phase = 'loading' | 'waiting' | 'setup' | 'your-move' | 'staged' | 'sending' | 'checking' | 'their-move' | 'over' | 'gone' | 'account' | 'failed';
export type Connection = 'online' | 'offline' | 'down' | 'auth';
/** One notice at a time; the next player action clears it. */
export type Notice = { kind: 'stale' | 'illegal' | 'offline' | 'refused' | 'draw-declined' | 'signed-in'; code?: ErrorCode; message?: string };
/** `refused`: the other player said no, and this player cannot ask again. */
export type Rematch = 'none' | 'mine' | 'theirs' | 'declined' | 'refused' | 'closed' | 'accepted';

export interface PeopleState {
  /** The same engine game that the shared board reads. */
  game?: Game;
  phase: Phase;
  /** The last server view. Draft moves never go into it. */
  view?: View;
  opponent: Opponent | null;
  /** The board to show: the draft position on your move, else the game position. */
  position?: Position;
  /** The turn in progress (your move only). */
  draft?: DraftTurn;
  /** Send is on: a finished draft and nothing waits. */
  canSend: boolean;
  /** The opponent's last turn, when it is your move: the screen plays it once and names it. */
  received?: ReceivedTurn;
  /** Your turn went in this visit and the opponent has not moved yet. */
  sent: boolean;
  draw: 'none' | 'mine' | 'theirs';
  drawsLeft: number;
  canOfferDraw: boolean;
  rematch: Rematch;
  rematchGame: string | null;
  /** The time left for the side to move, from the server clock; null with no deadline. */
  clock: { left: number | null; mine: boolean };
  claim: 'win' | 'end' | null;
  /** The action this game is sending or checking. Only a turn is a move. */
  request?: Action['type'];
  abortOpen: boolean;
  connection: Connection;
  notice?: Notice;
  /** A command whose answer is not known. `game` is its game (it can be another game: it holds all commands). */
  check?: { game: string | null; tries: number; canDiscard: boolean };
  /** M3: 'local' when the page engine is the game's engine; else the server checks each turn before it goes. */
  engine: 'local' | 'server';
  previewing?: boolean;
}

export interface ControllerOptions {
  server: PeopleServer;
  userId: string;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  locks?: LockManager;
  /** The host session that opens this controller must still own the action. */
  current?: () => Promise<unknown>;
  /** The page engine (`__KINGDOWN_PAGE_ENGINE__`); tests set it. */
  pageEngine?: string;
  savedDraft?: (view: View) => DraftPlan | undefined;
  now?: () => number;
  online?: () => boolean;
  uuid?: () => string;
}
type Pending = { receipt: Receipt | undefined; tries: number };

export function peopleController(options: ControllerOptions) {
  const cancellation = new AbortController(), signal = cancellation.signal;
  const obsolete = (error: unknown) => signal.aborted || error instanceof ObsoleteAction;
  const { server, now = Date.now, online = () => globalThis.navigator?.onLine !== false, uuid = () => crypto.randomUUID() } = options;
  const pageEngine = 'pageEngine' in options ? options.pageEngine : PAGE_ENGINE;
  const receipts = receiptStore(options.userId, options.storage, options.locks);
  const writer = receipts.data;
  const listeners = new Set<(state: PeopleState) => void>();
  let view: View | undefined, game: Game | undefined, draft: DraftTurn | undefined, received: ReceivedTurn | undefined;
  let fatal: 'gone' | 'account' | 'failed' | undefined, engine: 'local' | 'server' = 'server', connection: Connection = 'online';
  let notice: Notice | undefined, pending: Pending | undefined, sending: Action['type'] | undefined, busy = false, sent = false, declined = false;
  let previewing = false;
  let readAt = 0, skew = 0, readFails = 0, seenAt = -Infinity, target: string | undefined, epoch = 0;
  const currentAction = (mark = epoch) => async () => {
    signal.throwIfAborted();
    try { await options.current?.(); }
    catch (error) { if (error instanceof ObsoleteAction) cancellation.abort(error); throw error; }
    signal.throwIfAborted();
    if (mark !== epoch) throw new ObsoleteAction();
  };
  const offers = new Set<number>();
  let poll: ReturnType<typeof runPoll> | undefined;

  const myTurn = (v: View | undefined = view) => !!v && v.status === 'playing' && v.action === 'ready' && v.turn === v.seat;
  // The same rule as boardActions: the server ends a missed move only at the next command or sweep, so the client locks it.
  const late = (v: View) => v.kind !== 'solo' && v.deadline_at !== null && Date.parse(v.deadline_at) <= Date.parse(v.server_now) + (now() - readAt);
  const mine = (v: View | undefined = view) => myTurn(v) && !late(v!);
  function phase(): Phase {
    if (fatal) return fatal;
    if (!view) return 'loading';
    if (sending) return 'sending';
    if (pending && (!pending.receipt || pending.receipt.args.game_id === view.game_id)) return 'checking';
    if (view.status === 'waiting') return 'waiting';
    if (view.status === 'setup') return 'setup';
    if (view.status !== 'playing') return 'over';
    return mine() ? draft?.length ? 'staged' : 'your-move' : 'their-move';
  }
  function rematch(): Rematch {
    if (!view || view.status !== 'finished') return 'none';
    if (view.rematch_game_id) return 'accepted';
    if (view.rematch_allowed === false || view.opponent?.deleted) return declined && view.rematch_offer == null && !view.opponent?.deleted ? 'refused' : 'closed';
    if (view.rematch_offer === view.seat) return 'mine';
    if (view.rematch_offer != null) return 'theirs';
    return declined ? 'declined' : 'none';
  }
  function state(): PeopleState {
    const p = phase(), elapsed = now() - readAt;
    const deadline = view?.status === 'playing' && view.deadline_at ? Date.parse(view.deadline_at) : NaN;
    const actions = view ? boardActions(view, elapsed) : { abort: false, claim: null };
    const drawsLeft = Math.max(0, DRAW_OFFERS - offers.size);
    const playing = view?.status === 'playing' && !sending && p !== 'checking';
    return {
      phase: p, view, game, opponent: view?.opponent ?? null, position: draft?.position ?? game?.pos, draft: mine() ? draft : undefined,
      canSend: p === 'staged' && !!draft?.canFinish && !busy && !pending && connection !== 'auth',
      received: mine() ? received : undefined, sent,
      draw: !view || view.draw_offer == null ? 'none' : view.draw_offer === view.seat ? 'mine' : 'theirs',
      drawsLeft, canOfferDraw: !!playing && view!.kind !== 'solo' && view!.draw_offer == null && drawsLeft > 0,
      rematch: rematch(), rematchGame: view?.rematch_game_id ?? null,
      clock: { left: Number.isFinite(deadline) ? deadline - (now() + skew) : null, mine: myTurn() },
      request: sending ?? (p === 'checking' && pending?.receipt && pending.receipt.args.game_id === view?.game_id
        ? actionOf(pending.receipt)?.type : undefined),
      claim: actions.claim, abortOpen: !!view?.abort_open && view.status !== 'finished' && view.status !== 'aborted',
      connection, notice, engine, previewing,
      check: pending && { game: pending.receipt?.args.game_id ?? null, tries: pending.tries, canDiscard: !pending.receipt || pending.tries >= CHECKS_BEFORE_DISCARD },
    };
  }
  function stop() { cancellation.abort(new ObsoleteAction()); epoch++; poll?.stop(); }
  function emit() { if (signal.aborted) return; poll?.update(); const now = state(); for (const listener of listeners) listener(now); }

  /** The first draft of your move; `keep` stages earlier moves again when they are still legal. */
  function freshDraft(keep?: DraftPlan): DraftTurn | undefined {
    if (!game || !mine()) return;
    if (engine === 'server' && view) return listedDraft(game, view);
    return localDraft(game, keep);
  }
  type SavedPlan = (DraftPlan & { revision: number }) | null;
  const currentPlan = (): SavedPlan => view && draft ? { ...draftPlan(draft), revision: view.revision } : null;
  const timed = (next: View) => { readAt = now(); skew = Date.parse(next.server_now) - readAt; if (!Number.isFinite(skew)) skew = 0; };
  function countOffers(next: View) {
    for (const command of next.last_commands) if (command.seat === next.seat && command.action.type === 'draw' && command.action.choice === 'offer') offers.add(command.seq);
  }
  /** The saved turn is the command after its revision: it went in. */
  function wentIn(saved: Receipt, next: View): boolean {
    const action = actionOf(saved), first = next.last_commands.find(c => c.seq === saved.args.expected_revision + 1);
    return action?.type === 'turn' && first?.seat === next.seat && first.action.type === 'turn' && JSON.stringify(first.action.actions) === JSON.stringify(action.actions);
  }
  function good(next: View) {
    if (notice?.kind === 'offline') notice = undefined;
    readFails = 0; if (connection !== 'auth') connection = 'online'; timed(next); countOffers(next);
    if (pending?.receipt && pending.receipt.args.game_id === next.game_id && next.revision > pending.receipt.args.expected_revision) {
      // M12: a higher revision settles the saved command: it went in, or it can never go in.
      const done = pending.receipt; pending = undefined; void receipts.drop(done);
      if (wentIn(done, next)) sent = true;
    }
    if (next.kind !== 'solo' && now() - seenAt >= SEEN_MS) { seenAt = now(); void server.seen(next.game_id, signal).catch(() => {}); }
  }
  function badRead(error: unknown, first: boolean) {
    const fault = faultOf(error, online(), true);
    if (fault.code === 'MATCH_INCOMPATIBLE') fatal = 'failed';
    else if (fault.kind === 'auth') connection = 'auth';
    else if (fault.kind === 'offline') connection = 'offline';
    else if (fault.kind === 'gone' || fault.kind === 'account') fatal = fault.kind;
    // A failed open shows at once; poll failures stay quiet until the third in a row.
    else if (++readFails >= READS_BEFORE_DOWN || first) connection = 'down';
    emit();
  }

  /** Each seat uses its own saved king when this game admits it. */
  function setupChoice(order?: string) {
    if (!view?.options || !view.draw) return;
    const o = view.options, draw = { army: view.draw, hand: [...view.deal ?? []] };
    const choice = { ...(view.choices?.[view.seat] ?? defaultChoice(o, draw, view.seat, Math.random, false, view.setup_admission)), ...(order !== undefined ? { order } : {}) };
    try {
      const king = readSeatKing(options.storage, options.userId, view);
      if (!view.ready?.[view.seat] && king && !validateChoice(o, draw, { ...choice, king }, view.setup_admission)) choice.king = king;
    } catch { /* unreadable options keep the seat default */ }
    return choice;
  }
  function setupGame(next: View): Game | undefined {
    const choice = setupChoice();
    if (next.status !== 'setup' || !choice || !next.draw) return;
    const kings: Game['rules']['kings'] = [next.seat === 0 ? choice.king : null, next.seat === 1 ? choice.king : null];
    const setup = new Game(next.draw, { kings });
    // The other seat's chosen order stays private until both players confirm.
    const pos = setup.pos, board = pos.board.slice();
    for (let sq = 0; sq < 64; sq++) if (sq < 16 && next.seat === 1 || sq >= 48 && next.seat === 0) board[sq] = 0;
    setup.load({ ...pos, board });
    return setup;
  }
  async function readSteps(base: View, copy: Game, actions: string[]) {
    if (!base.engine_fingerprint) return;
    const reply = await server.draft(base.game_id, { expected_revision: base.revision, engine_fingerprint: base.engine_fingerprint, actions }, signal);
    return previewDraft(copy, base, actions, reply);
  }

  /** A full view: build the copy again. Restore a server draft only against that revision's preview. */
  async function adopt(next: View, keep?: SavedPlan) {
    const opening = !view, offerOpen = view && view.draw_offer === view.seat;
    timed(next); view = next; fatal = undefined;
    const copy = replicaOf(next);
    game = copy ?? positionOf(next) ?? setupGame(next);
    engine = copy && !needsServerPreview(next.engine_fingerprint, pageEngine) ? 'local' : 'server';
    if (!game && (next.status === 'playing' || next.status === 'finished')) {
      fatal = 'failed'; draft = received = undefined; emit(); return;
    }
    const plan = keep && sameDraftTurn(next, keep.revision) ? keep : opening && mine() ? options.savedDraft?.(next) : undefined;
    draft = freshDraft(plan);
    if (game && engine === 'server' && mine()) {
      const start = draft;
      if (!next.engine_fingerprint) { fatal = 'failed'; draft = undefined; }
      else if (!start || plan?.actions.length) {
        const actions = [...plan?.actions ?? []];
        let restored;
        try { restored = await readSteps(next, game, actions); }
        catch (error) {
          if (!actions.length || faultOf(error, online()).kind !== 'illegal') throw error;
          restored = start ?? await readSteps(next, game, []);
        }
        if (view !== next || signal.aborted) return;
        draft = restored;
        if (!restored) fatal = 'failed';
      }
      if (draft && plan?.chain && !restage(draft, [], plan.chain)) draft = draft.restart();
    }
    received = game && mine() && copy ? lastTurnOf(game, next) : undefined;
    if (received) sent = false;
    if (offerOpen && next.draw_offer == null && next.status === 'playing') notice = { kind: 'draw-declined' };
    good(next); emit();
  }
  async function fullRead(gameId: string, keep?: SavedPlan) {
    const mark = epoch;
    try {
      const next = await server.game(gameId, undefined, signal);
      if (mark !== epoch) return;
      if (next.status === 'setup') await seatKing(options.storage, options.userId, next, writer, currentAction(mark), signal);
      if (mark === epoch) await adopt(next, keep);
    }
    catch (error) { if (!obsolete(error) && mark === epoch) badRead(error, !view); }
  }
  /** A view after `view.revision` (a poll read or a command answer): play its moves on the copy. */
  function advance(next: View): boolean {
    if (!view || next.game_id !== view.game_id) return false;
    if (view.status === 'setup' && next.status === 'playing') return false;
    if (next.status === 'setup') { void adopt(next); return true; }
    if (next.engine_fingerprint !== view.engine_fingerprint || next.rules && !readableRules(next)) return false;
    if (next.revision === view.revision) {
      if (mine(next) && !draft) return false;
      view = { ...next, rules: next.rules ?? view.rules }; good(next); emit(); return true;
    }
    if (!game || !view.rules) return false;
    // The worker may have made a move the page cannot play, or a different position with the same LAN.
    if (engine === 'server' && next.fen !== view.fen) return false;
    const before = game.history.length, offerOpen = view.draw_offer === view.seat;
    let turns;
    try { turns = playCommands(game, view.revision, next); } catch { return false; }
    if (!turns) return false;
    for (const command of next.last_commands) if (command.seq > view.revision && command.seat !== next.seat && command.action.type === 'rematch' && command.action.choice === 'decline') declined = true;
    timed(next); view = { ...next, rules: next.rules ?? view.rules };
    const theirs = turns.filter(turn => turn.seat !== next.seat).at(-1);
    if (theirs) {
      received = { seq: theirs.seq, at: theirs.at, steps: theirs.steps }; sent = false;
      if (notice?.kind === 'stale' || notice?.kind === 'draw-declined') notice = undefined;
    }
    if (!mine()) draft = undefined;
    else if (game.history.length !== before || !draft) draft = freshDraft();
    if (offerOpen && next.draw_offer == null && next.status === 'playing') notice = { kind: 'draw-declined' };
    good(next); emit();
    return true;
  }

  /** Keep the commands that set the poll delay. */
  async function refresh() {
    if (!view || busy || fatal) return;
    const base = view, mark = epoch;
    try {
      const next = await server.game(base.game_id, pollSince(base), signal);
      if (mark !== epoch || view !== base || busy) return;
      if (!advance(next)) await fullRead(base.game_id, currentPlan());
    } catch (error) { if (!obsolete(error) && mark === epoch) badRead(error, false); }
  }

  /** The server refused the command: it cannot apply later. */
  async function refused(fault: Fault, keep?: SavedPlan) {
    if (fault.kind === 'stale') { notice = { kind: 'stale' }; if (view) await fullRead(view.game_id, keep); return; }
    if (fault.kind === 'ended') { if (view) await fullRead(view.game_id); return; }
    if (fault.kind === 'gone' || fault.kind === 'account') fatal = fault.kind;
    else notice = fault.kind === 'illegal' ? { kind: 'illegal' } : { kind: 'refused', code: fault.code, message: fault.message };
    emit();
  }
  /** The answer of a command: the view that it made. */
  async function landed(next: View, action: Action) {
    if (action.type === 'turn') sent = true;
    if (!advance(next) && view) await fullRead(view.game_id);
  }

  /**
   * The saved command: settle it before any other command (the old rule), with the M12 fix. A read that shows a
   * higher revision settles it with no send; at the same revision it goes again with its own ID (the server applies it
   * once). After two failed checks the player can discard it. True when no saved command waits.
   */
  async function settle(): Promise<boolean> {
    if (signal.aborted) return false;
    const current = currentAction();
    const saved = receipts.read();
    if (!saved) { pending = undefined; return true; }
    if (saved === 'unreadable') { pending = { receipt: undefined, tries: CHECKS_BEFORE_DISCARD }; emit(); return false; }
    const action = actionOf(saved), gameId = saved.args.game_id, expected = saved.args.expected_revision;
    const tries = pending?.receipt && JSON.stringify(pending.receipt) === JSON.stringify(saved) ? pending.tries : 0;
    // A start of the old page (create, find) is no game command: only Discard can free it here.
    if (!action || typeof expected !== 'number') { pending = { receipt: saved, tries: CHECKS_BEFORE_DISCARD }; emit(); return false; }
    pending = { receipt: saved, tries }; busy = true; emit();
    let read = true;
    try {
      const nextView = await server.game(gameId, expected, signal);
      await current();
      if (nextView.revision > expected) {
        await receipts.drop(saved); await current(); pending = undefined; busy = false;
        if (wentIn(saved, nextView)) sent = true;
        if (view?.game_id === gameId && !advance(nextView)) await fullRead(gameId);
        else emit();
        return true;
      }
      read = false;
      const next = await server.command(gameId, expected, action, saved.args.command_id, signal);
      await current();
      await receipts.drop(saved); await current(); pending = undefined; busy = false;
      if (connection === 'auth') connection = 'online';
      if (view?.game_id === gameId) await landed(next, action); else emit();
      return true;
    } catch (error) {
      busy = false;
      if (obsolete(error)) return false;
      const fault = faultOf(error, online(), read);
      if (settled(fault) && !(read && fault.code === 'RATE_LIMITED')) { // a limit on the read says nothing about the command
        await receipts.drop(saved);
        if (signal.aborted) return false;
        pending = undefined;
        if (view?.game_id === gameId) await refused(fault); else emit();
        return true;
      }
      if (fault.kind === 'auth') connection = 'auth';
      pending = { receipt: saved, tries: tries + 1 }; emit();
      return false;
    }
  }

  /** One command of this game, with its receipt written before the send. */
  async function command(action: Action, keep = currentPlan()): Promise<boolean> {
    if (signal.aborted || !view || busy || fatal || phase() === 'checking') return false;
    notice = undefined;
    const current = currentAction();
    const base = view;
    // A device can report offline while the game still answers. Verify with a read before
    // saving a command. A server-checked turn already got a successful preview below.
    if (!online() && !(action.type === 'turn' && engine === 'server')) {
      busy = true; sending = action.type; emit();
      let latest: View;
      try {
        latest = await server.game(base.game_id, base.revision, signal);
        await current();
      } catch (error) {
        busy = false; sending = undefined;
        if (obsolete(error)) return false;
        if (faultOf(error, online(), true).kind === 'offline') notice = { kind: 'offline' };
        badRead(error, false);
        return false;
      }
      busy = false; sending = undefined;
      if (view !== base) { emit(); return false; }
      if (latest.revision !== base.revision) {
        notice = { kind: 'stale' };
        if (!advance(latest)) await fullRead(base.game_id, keep);
        return false;
      }
      good(latest);
    }
    const receipt = receiptOf(base.game_id, base.revision, action, uuid());
    try { await current(); await receipts.hold(receipt, current, signal); await current(); }
    catch (error) {
      if (obsolete(error)) return false;
      if (!(error instanceof ReceiptBusy)) { notice = { kind: 'refused', message: 'Not sent. This device cannot save it. Free some space, then try again.' }; emit(); return false; }
      if (!await settle() || view !== base) return false;
      try { await receipts.hold(receipt, current, signal); await current(); }
      catch (retryError) { if (obsolete(retryError)) return false; throw retryError; }
    }
    busy = true; sending = action.type; emit();
    try {
      const next = await server.command(base.game_id, base.revision, action, receipt.args.command_id, signal);
      await current();
      await receipts.drop(receipt); await current(); busy = false; sending = undefined;
      await landed(next, action);
      return true;
    } catch (error) {
      busy = false; sending = undefined;
      if (obsolete(error)) return false;
      const fault = faultOf(error, online());
      if (!settled(fault)) {
        // The answer is not known: the receipt stays, and Check again sends it with the same ID.
        pending = { receipt, tries: 0 };
        if (fault.kind === 'auth') connection = 'auth'; else if (fault.kind === 'offline') connection = 'offline';
        emit(); return false;
      }
      await receipts.drop(receipt);
      if (signal.aborted) return false;
      await refused(fault, keep);
      return false;
    }
  }

  function edit(change: (draft: DraftTurn) => void) {
    const p = phase();
    if (!draft || busy || (p !== 'your-move' && p !== 'staged')) throw new Error('You cannot move now.');
    notice = undefined; change(draft); emit();
  }

  return {
    state, subscribe(listener: (state: PeopleState) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },

    /** Open a game: settle a saved command, then read the whole game. */
    async open(gameId: string) {
      epoch++; target = gameId;
      view = game = draft = received = undefined; fatal = undefined; notice = undefined; sent = declined = false; offers.clear(); readFails = 0;
      emit();
      const mark = epoch;
      await settle();
      if (mark === epoch) await fullRead(gameId);
    },
    /** Join by an invite link. Returns the fault when the server refuses or does not answer. */
    async join(key: InviteKey): Promise<Fault | undefined> {
      const current = currentAction();
      try {
        const joined = await server.join(key, signal);
        await bindSeatKing(options.storage, options.userId, joined, undefined, undefined, writer, current, signal);
        await current();
        epoch++; target = joined.game_id; view = undefined; notice = undefined; sent = declined = false; offers.clear(); readFails = 0;
        if (joined.rules && joined.history) await adopt(joined); else await fullRead(joined.game_id);
        return;
      } catch (error) {
        if (obsolete(error)) return;
        const fault = faultOf(error, online());
        if (fault.kind === 'auth') { connection = 'auth'; emit(); }
        return fault;
      }
    },
    /** The invite before a join (the landing). */
    async preview(key: InviteKey): Promise<JoinPreview | Fault> {
      try { return await server.preview(key, signal); } catch (error) { if (obsolete(error)) throw new ObsoleteAction(); return faultOf(error, online()); }
    },

    async stage(choice: Move): Promise<boolean> {
      if (engine === 'local') { edit(d => d.stage(choice)); return true; }
      const base = view, turn = draft, copy = game;
      if (!base || !copy || !turn?.open || busy || !mine() || !['your-move', 'staged'].includes(phase())) return false;
      const move = turn.canonical(choice);
      const step = turn.serverStep?.moves.find(m => m.move === move);
      if (!step) return false;
      const actions = [...turn.actions, step.lan], current = currentAction();
      busy = previewing = true; notice = undefined; emit();
      try {
        const checked = await readSteps(base, copy, actions);
        await current();
        if (view !== base || draft !== turn || !mine()) return false;
        if (!checked) { fatal = 'failed'; return false; }
        draft = checked;
        return true;
      } catch (error) {
        if (obsolete(error) || view !== base) return false;
        const fault = faultOf(error, online());
        if (fault.code === 'MATCH_INCOMPATIBLE') fatal = 'failed';
        else if (settled(fault)) await refused(fault, currentPlan());
        else badRead(error, true);
        return false;
      } finally { busy = previewing = false; emit(); }
    },
    bite: (source: number, square: number) => edit(d => d.bite(source, square)),
    undo: () => edit(d => d.undo()),
    arm: (key: string) => edit(d => d.arm(key)),

    /** Send the whole turn. With a second engine (M3) the server checks the turn first. */
    async send(): Promise<boolean> {
      if (!state().canSend || !draft || !view || busy) return false;
      const current = currentAction();
      const actions = turnActions(draft);
      if (!actions) return false;
      if (engine === 'server') {
        const base = view;
        busy = true; sending = 'turn'; notice = undefined; emit();
        try {
          if (!base.engine_fingerprint) throw new Error('The game has no engine identity.');
          const checked = await readSteps(base, draft.game, actions);
          await current();
          if (!checked) { busy = false; sending = undefined; fatal = 'failed'; emit(); return false; }
        } catch (error) {
          busy = false; sending = undefined;
          if (obsolete(error)) return false;
          const fault = faultOf(error, online());
          if (settled(fault)) await refused(fault, currentPlan());
          else {
            if (fault.kind === 'auth') connection = 'auth';
            else if (fault.kind === 'offline') { connection = 'offline'; notice = { kind: 'offline' }; }
            else connection = 'down';
            emit();
          }
          return false;
        }
        busy = false; sending = undefined;
        if (view !== base) return false;
      }
      return command({ type: 'turn', actions });
    },
    /** Check again: read the game and settle the saved command. */
    async check() { const free = await settle(); if (free) await refresh(); return free; },
    /** M12: after two failed checks, the player discards the saved command. The draft stays for a new Send. */
    async discard(): Promise<boolean> {
      if (signal.aborted) return false;
      const s = state();
      if (!s.check?.canDiscard) return false;
      await receipts.drop(pending?.receipt);
      if (signal.aborted) return false;
      pending = undefined; emit();
      return true;
    },
    /** After a new sign-in: the saved command goes with its own ID, then the game reads again. */
    async signedIn() {
      if (signal.aborted) return;
      connection = 'online'; emit();
      const had = !!pending?.receipt;
      const free = await settle();
      if (signal.aborted) return;
      if (had && free && !notice) notice = { kind: 'signed-in' };
      if (view) await refresh(); else if (target) await fullRead(target); emit();
    },
    refresh,

    /** Confirm this seat's king and its own back-rank order. */
    async ready(order?: string) {
      if (signal.aborted) return false;
      if (view?.status !== 'setup' || !view.options || !view.draw || view.ready?.[view.seat] || !view.options.arrangement && view.seat === 1 && view.ready?.[0] === false) return Promise.resolve(false);
      const opening = view, mark = epoch;
      try { await seatKing(options.storage, options.userId, opening, writer, currentAction(mark), signal); }
      catch (error) { if (error instanceof AccountDataClosed || obsolete(error)) return false; throw error; }
      if (mark !== epoch || view !== opening) return false;
      const choice = setupChoice(order)!;
      if (validateChoice(view.options, { army: view.draw, hand: [...view.deal ?? []] }, choice, view.setup_admission)) return Promise.resolve(false);
      const base = view, sent = await command({ type: 'choose', choice, ready: true });
      // The other seat can confirm at the same time. Retry once against its new revision.
      if (!sent && !busy && !pending && notice?.kind === 'stale' && view?.game_id === base.game_id && view.status === 'setup' && !view.ready?.[view.seat] && view.revision !== base.revision)
        return command({ type: 'choose', choice, ready: true });
      return sent;
    },

    offerDraw: () => state().canOfferDraw ? command({ type: 'draw', choice: 'offer' }) : Promise.resolve(false),
    answerDraw: (accept: boolean) => state().draw === 'theirs' && view?.status === 'playing' ? command({ type: 'draw', choice: accept ? 'accept' : 'decline' }) : Promise.resolve(false),
    /** The unsent turn does not count. */
    resign: () => view?.status === 'playing' ? command({ type: 'resign' }, null) : Promise.resolve(false),
    abort: () => state().abortOpen ? command({ type: 'abort' }, null) : Promise.resolve(false),
    claim: () => state().claim ? command({ type: 'claim', reason: 'timeout' }, null) : Promise.resolve(false),
    rematch: (choice: 'offer' | 'accept' | 'decline') => view?.status === 'finished' ? command({ type: 'rematch', choice }, null) : Promise.resolve(false),

    /** Start the poll (`src/plugin/poll.ts`) and the connection events. Returns the stop. */
    start(env: { page?: EventTarget & { readonly hidden: boolean }; net?: EventTarget } = {}) {
      const page = env.page ?? globalThis.document, net = env.net ?? globalThis;
      const pollView = (): PollView => {
        if (!view || fatal) return;
        // The rematch watch reads a finished game until a rematch or an answer comes (as `endPoll` of the old page).
        const watch = view.status === 'finished' && view.kind !== 'solo' && !view.rematch_game_id && !!view.opponent && !view.opponent.deleted && view.rematch_allowed !== false;
        return watch ? { ...view, status: 'playing', turn: (1 - view.seat) as 0 | 1 } : view;
      };
      const wentOnline = () => { if (connection === 'offline') connection = 'online'; if (notice?.kind === 'offline') notice = undefined; emit(); void (pending?.receipt ? settle() : Promise.resolve(true)).then(() => refresh()); };
      const wentOffline = () => { if (connection !== 'auth') connection = 'offline'; emit(); };
      net.addEventListener('online', wentOnline); net.addEventListener('offline', wentOffline);
      // Both players can reopen an old board before either first read sees the other.
      // Watch that first exchange briefly, even if activity is private.
      const opened = now();
      poll = page ? runPoll(() => view && !fatal ? {
        view: pollView(), read: refresh, fastStart: true, activeBoard: true,
        maxMs: view.status === 'playing' && view.opponent && !view.opponent.computer && now() - opened < 30_000 ? 3000 : undefined,
      } : undefined, () => !busy && connection !== 'auth', page) : undefined;
      return () => { stop(); poll = undefined; net.removeEventListener('online', wentOnline); net.removeEventListener('offline', wentOffline); };
    },
    stop,
    get signal() { return signal; },
    /** The game this controller shows (also while it loads). */
    get gameId() { return target; },
  };
}
export type PeopleController = ReturnType<typeof peopleController>;
