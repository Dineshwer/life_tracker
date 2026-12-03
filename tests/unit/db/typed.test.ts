/* Typed tables (supabase/drafts/0008_typed_tables.sql) on PGlite.
   - every schema fixture (typical, edge, nulls, extras) survives push -> pull exactly
   - sync semantics are unchanged: ok / conflict / gone / rejected, deletes, resurrect, cursor
   - the copy from public.records keeps data, versions, seqs and deleted items, and aborts on any difference
   - RLS, backups and restore
   Rehearsal on real data (never committed): LEDGER_EXPORT=/path/records.csv npx vitest run tests/unit/db/typed.test.ts
   The CSV is the Supabase SQL editor export of: select collection, id, data, deleted, version, seq, created_at, updated_at, device_id from public.records order by seq */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { createDb, createUser, asUser, asAdmin, item, SUPABASE_DIR } from './harness';
import { FIXTURES, VALID_GROUPS, syncId } from '../schema/fixtures';
import { firstDiff } from '../schema/roundtrip';
import { COLLECTIONS, type RemoteRow } from '../../../src/sync/types';

const TYPED_SQL = readFileSync(join(SUPABASE_DIR, 'drafts', '0008_typed_tables.sql'), 'utf8');
const applyTyped = (db: PGlite) => db.exec(TYPED_SQL);
async function typedDb() { const db = await createDb(); await applyTyped(db); return db; }

type Row = { collection: string; id: string; data: Record<string, unknown>; deleted: boolean; version: number; seq: number };
const pullAll = async (db: PGlite, uid: string, after = 0): Promise<Row[]> => {
  const out: Row[] = [];
  for (;;) {
    const page = (await asUser(db, uid).rpc('pull_changes', { p_after: after, p_limit: 1000 })) as Row[];
    if (!Array.isArray(page) || !page.length) return out;
    out.push(...page.map((r) => ({ ...r, version: Number(r.version), seq: Number(r.seq) })));
    after = Number(page[page.length - 1].seq);
  }
};

/** Load rows into public.records exactly as given (the version/seq trigger is switched off for the load). */
async function loadRecords(db: PGlite, uid: string, rows: { collection: string; id: string; data: unknown; deleted: boolean; version: number; seq: number; created_at?: string; updated_at?: string; device_id?: string | null }[]) {
  await db.exec('alter table public.records disable trigger records_before_write');
  for (const r of rows) {
    await db.query(`insert into public.records (user_id, collection, id, data, deleted, version, seq, created_at, updated_at, device_id)
                    values ($1, $2, $3, $4::jsonb, $5, $6, $7, coalesce($8::timestamptz, now()), coalesce($9::timestamptz, now()), $10)`,
      [uid, r.collection, r.id, JSON.stringify(r.data), r.deleted, r.version, r.seq, r.created_at ?? null, r.updated_at ?? null, r.device_id ?? null]);
  }
  await db.exec('alter table public.records enable trigger records_before_write');
  await db.query(`select setval('public.records_seq', (select max(seq) from public.records))`);
}

describe('typed tables: every fixture survives push -> pull exactly', () => {
  it('typical, edge, nulls and extras, for all 19 collections', async () => {
    const db = await typedDb(); const uid = await createUser(db); const s = asUser(db, uid);
    const failures: string[] = []; let n = 0;
    for (const c of COLLECTIONS) for (const g of VALID_GROUPS) for (const [i, it] of FIXTURES[c][g].entries()) {
      // one user per fixture keeps ids from colliding across groups
      const u = await createUser(db); const su = asUser(db, u); const id = syncId(c, it); n++;
      const [r] = await su.push([item(c, id, it, 0)]);
      if (r.status !== 'ok') { failures.push(`${c}.${g}[${i}] push: ${r.status} ${r.reason ?? ''}`); continue; }
      const rows = await pullAll(db, u);
      const d = firstDiff(it, rows[0]?.data);
      if (rows.length !== 1 || d) { failures.push(`${c}.${g}[${i}]: ${d ?? `${rows.length} rows`}`); continue; }
      // the row the push answered with is the same object
      const d2 = firstDiff(it, r.row?.data); if (d2) failures.push(`${c}.${g}[${i}] push row: ${d2}`);
      // writing it again (an update) keeps it exact and bumps the version by one
      const [r2] = await su.push([item(c, id, it, 1)]);
      const back = await pullAll(db, u);
      if (r2.status !== 'ok' || Number(r2.row?.version) !== 2 || firstDiff(it, back[0]?.data)) failures.push(`${c}.${g}[${i}] update: ${r2.status} v${r2.row?.version}`);
    }
    void s;
    expect(failures, failures.join('\n')).toEqual([]);
    expect(n).toBeGreaterThan(100);
  }, 300_000);

  it('values are in real columns, `extra` only holds what columns cannot', async () => {
    const db = await typedDb(); const uid = await createUser(db); const s = asUser(db, uid);
    await s.push([item('habits', 'h1', { id: 'h1', name: 'Read', stat: 'mind', cadence: { type: 'weekly', perWeek: 3 }, xp: 12.5, color: 'red', minimum: null })]);
    const [h] = await asAdmin(db).query(`select name, stat, xp, cadence_type, cadence_per_week, minimum, extra from public.habits where user_id = $1`, [uid]);
    expect(h).toMatchObject({ name: 'Read', stat: 'mind', cadence_type: 'weekly', minimum: null, extra: { color: 'red', minimum: null } });
    expect(Number(h.xp)).toBe(12.5);
    expect(Number(h.cadence_per_week)).toBe(3);
    await s.push([item('workouts', 'w1', { id: 'w1', date: '2026-12-01', name: 'Pull', sets: [{ id: 's1', exercise: 'Pull-up', reps: 8, weight: 0, unit: 'bw' }, { id: 's2', exercise: 'Row', reps: 10, weight: 20.5, unit: 'kg' }] })]);
    const sets = await asAdmin(db).query(`select position, exercise, reps, weight, unit from public.workout_sets where user_id = $1 order by position`, [uid]);
    expect(sets.map((x) => [x.position, x.exercise, Number(x.reps), Number(x.weight), x.unit])).toEqual([[0, 'Pull-up', 8, 0, 'bw'], [1, 'Row', 10, 20.5, 'kg']]);
    const [w] = await asAdmin(db).query(`select extra from public.workouts where user_id = $1`, [uid]);
    expect(w.extra).toBeNull();
  });
});

describe('typed tables: sync semantics', () => {
  it('conflict, gone, rejected, delete, resurrect, delete of an unknown item', async () => {
    const db = await typedDb(); const uid = await createUser(db); const s = asUser(db, uid);
    const t = (title: string) => ({ id: 't1', title, done: false, context: 'job', tags: [], effort: 1, stat: 'skill' });
    expect((await s.push([item('tasks', 't1', t('a'), 0)]))[0].status).toBe('ok');
    expect((await s.push([item('tasks', 't1', t('b'), 0)]))[0]).toMatchObject({ status: 'conflict', row: { version: 1, data: t('a') } });
    expect((await s.push([item('tasks', 'nope', t('x'), 3)]))[0].status).toBe('gone');
    const bad = (await s.push([item('tasks', 't2', { ...t('x'), id: 't2', effort: 7 }, 0)]))[0];
    expect(bad.status).toBe('rejected');
    // delete: the row leaves the table, a tombstone with the next version appears, pull reports it
    const del = (await s.push([item('tasks', 't1', {}, 1, true)]))[0];
    expect(del).toMatchObject({ status: 'ok', row: { deleted: true, version: 2, data: {} } });
    const admin = asAdmin(db);
    expect(await admin.query(`select count(*)::int n from public.tasks`)).toEqual([{ n: 0 }]);
    expect(await admin.query(`select collection, id, version::int from public.deleted_items`)).toEqual([{ collection: 'tasks', id: 't1', version: 2 }]);
    const pulled = await pullAll(db, uid);
    expect(pulled.find((r) => r.id === 't1')).toMatchObject({ deleted: true, version: 2 });
    // a stale device editing it gets a conflict with the tombstone
    expect((await s.push([item('tasks', 't1', t('stale'), 1)]))[0]).toMatchObject({ status: 'conflict', row: { deleted: true, version: 2 } });
    // resurrect from the tombstone's version: the version line continues, the tombstone goes
    expect((await s.push([item('tasks', 't1', t('back'), 2)]))[0]).toMatchObject({ status: 'ok', row: { deleted: false, version: 3, data: t('back') } });
    expect(await admin.query(`select count(*)::int n from public.deleted_items`)).toEqual([{ n: 0 }]);
    // deleting an item the server never had stores a tombstone (as before)
    expect((await s.push([item('habits', 'ghost', {}, 0, true)]))[0]).toMatchObject({ status: 'ok', row: { deleted: true, version: 1 } });
  });

  it('pull is ordered by one cursor across all tables and pages correctly', async () => {
    const db = await typedDb(); const uid = await createUser(db); const s = asUser(db, uid);
    const items = Array.from({ length: 30 }, (_, i) => i % 2
      ? item('xp', `x${i}`, { id: `x${i}`, date: '2026-12-01', stat: 'body', amount: i, reason: 'r' })
      : item('kv', `k${i}`, { id: `k${i}`, value: String(i) }));
    await s.push(items);
    const page1 = (await s.rpc('pull_changes', { p_after: 0, p_limit: 10 })) as Row[];
    expect(page1.length).toBe(10);
    const all = await pullAll(db, uid);
    expect(all.length).toBe(30);
    const seqs = all.map((r) => r.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(30);
    expect(await pullAll(db, uid, seqs[29])).toEqual([]);
  });

  it('RLS: clients read only their own rows and cannot write tables directly', async () => {
    const db = await typedDb(); const a = await createUser(db); const b = await createUser(db);
    await asUser(db, a).push([item('kv', 'secret', { id: 'secret', value: 'a' }), item('kv', 'gone', {}, 0, true)]);
    expect(await pullAll(db, b)).toEqual([]);
    expect(await asUser(db, b).query(`select * from public.preferences`)).toEqual([]);
    expect(await asUser(db, b).query(`select * from public.deleted_items`)).toEqual([]);
    expect((await asUser(db, a).query(`select key from public.preferences`)).map((r) => r.key)).toEqual(['secret']);
    await expect(asUser(db, a).query(`insert into public.preferences (user_id, key, value, seq) values ($1, 'x', 'y', 1)`, [a])).rejects.toThrow();
    await expect(asUser(db, a).query(`update public.preferences set value = 'z'`)).rejects.toThrow();
    await expect(asUser(db, null).rpc('pull_changes', { p_after: 0 })).rejects.toThrow();
  });

  it('backup and restore through the typed tables', async () => {
    const db = await typedDb(); const uid = await createUser(db); const s = asUser(db, uid);
    await s.push([item('kv', 'a', { id: 'a', value: '1' }), item('kv', 'b', { id: 'b', value: '2', note: 'kept' })]);
    const b = await s.rpc('take_backup');
    expect(Number(b.row_count)).toBe(2);
    await s.push([item('kv', 'a', {}, 1, true), item('kv', 'b', { id: 'b', value: 'changed' }, 1), item('kv', 'c', { id: 'c', value: '3' })]);
    const today = String(b.taken_on).slice(0, 10);
    await s.rpc('restore_backup', { p_date: today, p_kind: 'daily' });
    const live = (await pullAll(db, uid)).filter((r) => !r.deleted).sort((x, y) => x.id.localeCompare(y.id));
    expect(live.map((r) => [r.id, r.data])).toEqual([['a', { id: 'a', value: '1' }], ['b', { id: 'b', value: '2', note: 'kept' }]]);
  });
});

describe('typed tables: copy from public.records', () => {
  it('keeps data, versions, seqs and deleted items; cursors stay valid', async () => {
    const db = await createDb(); const uid = await createUser(db); const other = await createUser(db);
    const rows: Parameters<typeof loadRecords>[2] = []; let seq = 10;
    for (const c of COLLECTIONS) for (const it of [...FIXTURES[c].typical, ...FIXTURES[c].extras]) {
      const id = syncId(c, it); if (rows.some((r) => r.collection === c && r.id === id)) continue;
      rows.push({ collection: c, id, data: it, deleted: false, version: 1 + (seq % 5), seq: seq += 3 });
    }
    rows.push({ collection: 'xp', id: 'dead-1', data: {}, deleted: true, version: 4, seq: seq += 3 });
    rows.push({ collection: 'channels', id: 'dead-2', data: {}, deleted: true, version: 2, seq: seq += 3 });
    await loadRecords(db, uid, rows);
    await asUser(db, other).push([item('kv', 'theirs', { id: 'theirs', value: 'x' })]);
    const before = (await asUser(db, uid).query(`select collection, id, data, deleted, version::int, seq::int from public.records order by seq`)) as Row[];

    await applyTyped(db);
    const after = await pullAll(db, uid);
    expect(after.length).toBe(before.length);
    const key = (r: Row) => `${r.collection}/${r.id}`;
    const byKey = new Map(after.map((r) => [key(r), r]));
    for (const b of before) {
      const a = byKey.get(key(b));
      expect(a, key(b)).toBeDefined();
      expect([a!.deleted, a!.version, a!.seq], key(b)).toEqual([b.deleted, b.version, b.seq]);
      if (!b.deleted) expect(firstDiff(b.data, a!.data), key(b)).toBeNull();
    }
    // a device that had pulled up to the old max cursor sees nothing new; new writes get a higher seq
    const maxSeq = Math.max(...before.map((r) => r.seq));
    expect(await pullAll(db, uid, maxSeq)).toEqual([]);
    const [w] = await asUser(db, uid).push([item('kv', 'new', { id: 'new', value: '1' })]);
    expect(Number(w.row.seq)).toBeGreaterThan(maxSeq);
    // the old table is frozen
    await expect(asAdmin(db).query(`delete from public.records`)).rejects.toThrow(/frozen/);
    expect((await asAdmin(db).query(`select * from public.verify_migration() where live_missing + live_different + tombstones_missing > 0`))).toEqual([]);
  }, 120_000);

  it('a row that cannot be mapped aborts everything (nothing changes)', async () => {
    const db = await createDb(); const uid = await createUser(db);
    await loadRecords(db, uid, [
      { collection: 'kv', id: 'ok', data: { id: 'ok', value: '1' }, deleted: false, version: 1, seq: 1 },
      { collection: 'habits', id: 'broken', data: { id: 'broken', name: 'x' }, deleted: false, version: 1, seq: 2 },
    ]);
    await expect(applyTyped(db)).rejects.toThrow(/NOTHING was changed/);
    expect(await asAdmin(db).query(`select to_regclass('public.habits') as t`)).toEqual([{ t: null }]);
    expect((await asAdmin(db).query(`select count(*)::int n from public.records`))[0].n).toBe(2);
  });
});

/* ---------------- rehearsal on the owner's real export (skipped unless LEDGER_EXPORT is set) ---------------- */
function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n') { row.push(f); out.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  return out;
}
const EXPORT = process.env.LEDGER_EXPORT;
describe.skipIf(!EXPORT || !existsSync(EXPORT))('rehearsal on the real export', () => {
  it('copies every row exactly', async () => {
    const [head, ...lines] = parseCsv(readFileSync(EXPORT!, 'utf8')).filter((r) => r.length > 1);
    const col = (n: string) => head.indexOf(n);
    const rows = lines.map((l) => ({
      collection: l[col('collection')], id: l[col('id')], data: JSON.parse(l[col('data')]), deleted: l[col('deleted')] === 'true',
      version: Number(l[col('version')]), seq: Number(l[col('seq')]), created_at: l[col('created_at')], updated_at: l[col('updated_at')], device_id: l[col('device_id')] || null,
    }));
    const db = await createDb(); const uid = await createUser(db);
    await loadRecords(db, uid, rows);
    await applyTyped(db);   // throws (and changes nothing) on any difference
    const report = await asAdmin(db).query(`select v.*, e.rows_with_extra, e.fields from public.verify_migration() v
      left join public._sync_registry g on g.collection = v.collection left join public.extra_usage() e on e.table_name = g.table_name order by 1`);
    console.table(report.map((r) => ({ ...r, fields: r.fields ?? '' })));
    expect(report.every((r) => Number(r.live_missing) === 0 && Number(r.live_different) === 0 && Number(r.tombstones_missing) === 0)).toBe(true);
    expect((await pullAll(db, uid)).length).toBe(rows.length);
  }, 120_000);
});

/* ---------------- the real app adapter (src/sync/remote.ts) against the typed tables ---------------- */
import { createSupabaseRemote, TYPED_TABLES } from '../../../src/sync/remote';
import { pgliteClient } from '../pgliteClient';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('app adapter on typed tables', () => {
  it('pulls through pull_changes and turns realtime events into fetched rows', async () => {
    const db = await typedDb(); const uid = await createUser(db);
    // a client whose realtime channel records the bindings and lets the test fire events
    const handlers: { table: string; fn: (p: unknown) => void }[] = []; let status: ((s: string) => void) | undefined;
    const base = pgliteClient(db, uid, { pullChanges: true });
    const fakeChannel = { on: (_e: string, f: { table: string }, fn: (p: unknown) => void) => { handlers.push({ table: f.table, fn }); return fakeChannel; },
                          subscribe: (cb: (s: string) => void) => { status = cb; return fakeChannel; } };
    const client = { ...base, channel: () => fakeChannel, removeChannel: async () => 'ok' } as unknown as SupabaseClient;
    const a = createSupabaseRemote(client, uid);
    const b = createSupabaseRemote(pgliteClient(db, uid, { pullChanges: true }), uid);
    const task = (title: string) => ({ id: 't1', title, done: false, context: 'job', tags: ['x'], effort: 2, stat: 'skill' });

    await a.push([{ collection: 'tasks', id: 't1', data: task('first'), deleted: false, base_version: 0 }], 'a');
    expect((await a.pull(0, 100)).map((r) => r.data)).toEqual([task('first')]);
    expect(a.pullMode()).toBe('rpc');

    const got: RemoteRow[] = []; const statuses: string[] = [];
    const off = a.subscribe((r) => got.push(r), (s) => statuses.push(s));
    await new Promise((r) => setTimeout(r, 100));
    expect(handlers.map((h) => h.table).sort()).toEqual([...TYPED_TABLES].sort());
    status?.('SUBSCRIBED'); expect(statuses).toEqual(['live']);

    // device b edits; the event only says "tasks changed", the adapter fetches the real row
    await b.push([{ collection: 'tasks', id: 't1', data: task('second'), deleted: false, base_version: 1 }], 'b');
    handlers.find((h) => h.table === 'tasks')!.fn({ new: { id: 't1', user_id: uid, title: 'second' } });
    handlers.find((h) => h.table === 'tasks')!.fn({ new: { id: 't1' } });   // a burst is debounced into one fetch
    await new Promise((r) => setTimeout(r, 600));
    expect(got.map((r) => [r.id, r.version, r.data])).toEqual([['t1', 2, task('second')]]);

    // a delete arrives as a tombstone through deleted_items
    await b.push([{ collection: 'tasks', id: 't1', data: {}, deleted: true, base_version: 2 }], 'b');
    handlers.find((h) => h.table === 'deleted_items')!.fn({ new: {} });
    await new Promise((r) => setTimeout(r, 600));
    expect(got.at(-1)).toMatchObject({ id: 't1', deleted: true, version: 3 });
    off();
  });
});
