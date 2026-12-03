/* The REAL Supabase adapter (src/sync/remote.ts) through a PGlite-backed client.
   The shared Remote contract pushes free-form items ({ v: 1 }), which the typed tables (0008) would reject, so it runs on the public.records-era
   schema (0001-0007) with a pull_changes shim: that checks the adapter's own logic (paging, versions, conflicts, errors). The adapter against the
   real typed tables, including realtime nudges, is tested in tests/unit/db/typed.test.ts. */
import { describe, expect, it } from 'vitest';
import { describeRemoteContract } from './remote.contract';
import { createDb, asAdmin } from './db/harness';
import { PULL_CHANGES_SQL, pgliteClient, type ClientLog } from './pgliteClient';
import { createSupabaseRemote, isMissingFunction } from '../../src/sync/remote';
import { USER_A } from './supabaseRemote.fixtures';

const world = async () => {
  const db = await createDb({ upTo: 'legacy' }); await asAdmin(db).exec(PULL_CHANGES_SQL);
  const users = new Set<string>();
  return { remote: (u: string) => { if (!users.has(u)) { users.add(u); void db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [u, `${u}@test.local`]); } return createSupabaseRemote(pgliteClient(db, u, { pullChanges: true }), u); }, close: () => db.close() };
};
describeRemoteContract('Supabase adapter (pull_changes)', world);

describe('adapter errors and calls', () => {
  it('pulls only through pull_changes (never a table select)', async () => {
    const db = await createDb({ upTo: 'legacy' }); await asAdmin(db).exec(PULL_CHANGES_SQL);
    await db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [USER_A, 'a@test.local']);
    const log: ClientLog = { rpcs: [], selects: 0 };
    const r = createSupabaseRemote(pgliteClient(db, USER_A, { pullChanges: true }, log), USER_A);
    await r.push([{ collection: 'tasks', id: 't1', data: { id: 't1' }, deleted: false, base_version: 0 }], 'd');
    expect((await r.pull(0, 10)).map((x) => x.id)).toEqual(['t1']);
    expect(log.rpcs.filter((n) => n === 'pull_changes').length).toBe(1);
    expect(log.selects).toBe(0);
    await db.close();
  }, 60_000);
  it('a database without pull_changes gives the owner a clear "upgrade not applied" error (and nothing is lost locally)', async () => {
    const db = await createDb({ upTo: 'legacy' });
    await db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [USER_A, 'a@test.local']);
    const r = createSupabaseRemote(pgliteClient(db, USER_A, { pullChanges: false }), USER_A);
    await expect(r.pull(0, 10)).rejects.toThrow(/database upgrade has not been applied/);
    await db.close();
  }, 60_000);
  it('isMissingFunction recognises the PostgREST / Postgres signals', () => {
    expect(isMissingFunction({ code: 'PGRST202' })).toBe(true); expect(isMissingFunction({ status: 404 })).toBe(true); expect(isMissingFunction({ code: '42883' })).toBe(true);
    expect(isMissingFunction({ code: '42501', status: 403 })).toBe(false);
  });
});
