/**
 * Test support: friends, requests and blocks in memory for the fake server (`fake-server.ts`), with the answers of the
 * real one (`src/online/accounts.ts`, `src/match/store.ts`; tested in `src/online/friends.db.test.ts`). It holds the order
 * and no dates: a request never gets old here. No app code imports it.
 */
import type { Icon } from '../../account/profile';
import type { FoundPlayer, Friend, FriendsPage, FriendState } from '../../match/protocol';

interface Person { user_id: string; handle: string | null; icon: Icon | null }
const fail = (code: string, status: number, message: string) => { throw Object.assign(new Error(message), { code, status }); };

/** `person` gives the account of an actor (the bearer token); `actors` are the players that a name can find. */
export function fakeFriends(actors: readonly string[], person: (actor: string) => Promise<Person>) {
  /** "from>to kind" with its place in time. */
  const rows = new Map<string, number>(), noInvites = new Set<string>();
  let clock = 0, serial = 0;
  const requests = new Map<string, string>();
  const has = (from: string, to: string, kind: string) => rows.has(`${from}>${to} ${kind}`);
  const drop = (from: string, to: string, kind: string) => rows.delete(`${from}>${to} ${kind}`);
  const add = (from: string, to: string, kind: string, at = ++clock) => { rows.set(`${from}>${to} ${kind}`, at); };
  const friends = (a: string, b: string) => has(a, b, 'follow') && has(b, a, 'follow');
  /** An ended request keeps its place, so that the same one never comes back as a new one. */
  const withdraw = (from: string, to: string) => { const at = rows.get(`${from}>${to} follow`); if (at !== undefined) { drop(from, to, 'follow'); add(from, to, 'withdrawn', at); } };
  const asks = (from: string, to: string) => has(from, to, 'follow') && !has(to, from, 'follow') && !has(to, from, 'decline') && !noInvites.has(to);
  const state = (me: string, other: string): FriendState => has(other, me, 'block') ? 'closed' : has(me, other, 'block') ? 'blocked'
    : friends(me, other) ? 'friend' : asks(other, me) ? 'asks' : noInvites.has(other) ? 'closed' : has(me, other, 'follow') ? 'asked' : 'open';
  async function row(me: string, other: string): Promise<Friend> {
    const { user_id, handle, icon } = await person(other);
    const relation = state(me, other);
    return { user_id, handle: handle!, icon, source: 'lookup', state: relation,
      ...(relation === 'asks' && { request_id: requests.get(`${other}>${me}`) }) };
  }
  async function found(me: string, other: string): Promise<FoundPlayer> {
    const one = await row(me, other);
    return one.state === 'closed' ? { ...one, user_id: null, icon: null, state: 'closed' } : one;
  }
  async function who(target: { handle?: string; user_id?: string }) {
    for (const actor of actors) { const one = await person(actor); if (target.user_id ? one.user_id === target.user_id : one.handle === target.handle?.trim().toLowerCase()) return actor; }
    return fail('NOT_FOUND', 404, 'Player not found') as never;
  }
  const list = async (me: string, wanted: FriendState) => Promise.all([...rows].sort((a, b) => b[1] - a[1]).map(([key]) => key).filter(key => key.endsWith(`>${me} follow`)).map(key => key.split('>')[0]).filter(other => state(me, other) === wanted).map(other => row(me, other)));
  return {
    requests: (me: string) => list(me, 'asks'),
    async page(me: string, handle?: string): Promise<FriendsPage> {
      if (handle === undefined) {
        // The fixture's roster represents past opponents, never a global player directory.
        const eligible = actors.filter(other => other !== me && !has(other, me, 'decline') && ['asked', 'open'].includes(state(me, other)));
        const opponents = await Promise.all(eligible.map(other => row(me, other)));
        return { friends: await list(me, 'friend'), requests: await list(me, 'asks'), opponents, next_after: null };
      }
      const other = await who({ handle });
      if (other === me) fail('NOT_FOUND', 404, 'Player not found');
      return { friends: [await found(me, other)], next_after: null };
    },
    async relate(me: string, { kind, request_id, ...target }: { kind: string; request_id?: string; handle?: string; user_id?: string }) {
      const other = await who(target);
      if (kind === 'block') {
        if (friends(me, other)) { drop(me, other, 'follow'); drop(other, me, 'follow'); }
        withdraw(me, other); withdraw(other, me); add(me, other, 'block'); return;
      }
      if (request_id !== undefined) {
        if (requests.get(`${other}>${me}`) !== request_id || friends(me, other) && requests.get(`${me}>${other}`) !== request_id)
          fail('NOT_FOUND', 404, 'This friend request is no longer available.');
        if (kind === 'decline') drop(me, other, 'follow');
        if (kind === 'accept' && !friends(me, other) && !asks(other, me)) fail('NOT_FOUND', 404, 'This friend request is no longer available.');
      }
      if (kind === 'decline') { if (!friends(me, other)) add(me, other, 'decline'); return; }
      const theirs = has(other, me, 'follow');
      if (has(me, other, 'block') || has(other, me, 'block') || !theirs && noInvites.has(other)) fail('FORBIDDEN', 403, 'You cannot invite this player now. Choose another friend.');
      if (!has(me, other, 'follow')) {
        requests.set(`${me}>${other}`, request_id ?? String(++serial));
        add(me, other, 'follow', theirs ? undefined : rows.get(`${me}>${other} withdrawn`));
      }
      for (const kind of ['decline', 'withdrawn']) { drop(me, other, kind); if (theirs) drop(other, me, kind); }
      return { state: theirs ? 'friend' : 'asked' };
    },
    async unrelate(me: string, { kind, ...target }: { kind: string; handle?: string; user_id?: string }) {
      const other = await who(target);
      if (kind === 'block') { drop(me, other, 'block'); return; }
      if (!friends(me, other)) { withdraw(me, other); return; }
      drop(me, other, 'follow'); drop(other, me, 'follow'); add(me, other, 'decline');
    },
    isBlocked: async (me: string, target: { user_id?: string }) => has(me, await who(target), 'block'),
    takesInvites: (actor: string) => !noInvites.has(actor),
    setInvites(actor: string, on: boolean) { if (on) noInvites.delete(actor); else noInvites.add(actor); },
  };
}
export type FakeFriends = ReturnType<typeof fakeFriends>;
