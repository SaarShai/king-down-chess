import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { expect, it } from 'vitest';
import { createWebAccountAccess } from '../../src/api/account-access';
import { AccountService } from '../../src/online/accounts';
import { GameService } from '../../src/match/service';
import { DEFAULT_OPTIONS } from '../../src/match/setup';
import { PostgresMatchStore } from '../../src/match/store';
import { ownTestDatabase } from './own-test-db';

it.skipIf(!process.env.PLUGIN_TEST_DATABASE_URL)('keeps links and both save readers working on 0032 plus 0039 with contact off', async () => {
  const url = await ownTestDatabase('linksonly', undefined, true);
  const db = new pg.Pool({ connectionString: url.href });
  const store = new PostgresMatchStore(db, 'links'), games = new GameService(store, randomUUID());
  const [a, b] = [randomUUID(), randomUUID()];
  const open = (enabled: boolean) => db.query('insert into public.web_account_access(singleton,enabled) values(true,$1) on conflict(singleton) do update set enabled=excluded.enabled', [enabled]);
  try {
    expect(await store.hasFriends()).toBe(false);
    await open(true);
    expect(await createWebAccountAccess(db, false)(true)).toMatchObject({ enabled: true });
    for (const id of [a, b]) {
      await db.query('insert into auth.users(id) values($1)', [id]);
      await db.query('update public.profiles set handle=$2 where id=$1', [id, 'test-' + id.slice(0, 7)]);
    }
    const classic = { at: 1, v: { rules: { promotionSet: 'standard' } } };
    const newer = { at: 3, v: { rules: { promotionSet: 'lineup:ALOGKMSR:RSMGKOLA' } } };
    const reader = await db.connect();
    try {
      await reader.query('begin');
      await reader.query("select set_config('request.jwt.claim.sub',$1,true)", [a]);
      await reader.query('set local role authenticated');
      await reader.query('insert into public.user_data(user_id,saved_game,lineup_game) values($1,$2,$3) on conflict(user_id) do update set saved_game=excluded.saved_game,lineup_game=excluded.lineup_game', [a, classic, newer]);
      await reader.query('update public.user_data set lineup_game=$1 where user_id=$2', [{ ...newer, at: 2 }, a]);
      expect((await reader.query('select saved_game from public.user_data')).rows).toEqual([{ saved_game: classic }]);
      expect((await reader.query('select lineup_game from public.user_data')).rows).toEqual([{ lineup_game: newer }]);
      await expect(reader.query('update public.user_data set saved_game=$1 where user_id=$2', [newer, a])).rejects.toMatchObject({ code: '23514' });
    } finally { await reader.query('rollback'); reader.release(); }

    const options = { ...DEFAULT_OPTIONS, arrangement: false };
    const start = (reads: number) => games.create(a, { kind: 'friend', options, open_link: true }, randomUUID(), 'web', reads);
    const pending = await start(1);
    const checkLink = async (expected: string | null) => {
      const view = await games.view(a, pending.game_id);
      expect(view.invitation).toBeUndefined();
      expect(view.invite_id === expected, 'the sender sees the current open link on the board').toBe(true);
      const list = await games.inbox(a);
      expect(list.find(row => row.game_id === pending.game_id)?.invite_id === expected, 'the inbox agrees').toBe(true);
    };
    expect(pending.invite_id === pending.invite!.invite_id, 'the first response retains the new link').toBe(true);
    await checkLink(pending.invite!.invite_id);
    const rotated = await games.invite(a, pending.game_id, { open_link: true, rotate: true });
    expect(rotated.invite_id !== pending.invite!.invite_id).toBe(true);
    await checkLink(rotated.invite_id);
    await open(false);
    await checkLink(null);
    await open(true);
    await games.join(b, rotated.token, 1);
    await checkLink(null);
    for (const [sender, joining] of [[1, 1], [1, 0], [0, 1]]) {
      const link = await start(sender);
      const token = link.invite!.token;
      await games.preview(b, token);
      const view = await games.join(b, token, joining);
      expect(view.status).toBe('playing');
      expect(view.rules?.promotionSet).toMatch(sender && joining ? /^lineup:/ : /^standard$/);
      expect(view.rematch_allowed).toBe(false);
    }
    await expect(games.friends(a, { mine: '1' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(games.create(a, { kind: 'friend', options, recipient_id: b })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
    await expect(new AccountService(store).relate(a, { kind: 'follow', user_id: b })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await open(false);
    await expect(start(1)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  } finally {
    await db.query('delete from auth.users where id = any($1)', [[a, b]]);
    await db.end();
  }
}, 90_000);
