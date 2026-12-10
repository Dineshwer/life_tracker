import { describe, it, expect, beforeAll } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDb, createUser, asUser, asAdmin, item, applyMigrations } from './harness';

/* 0010 couple mode: invites, linking, what a partner can and cannot read, shared items, unlink archive, moods, habits.mustDo. */

const habit = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `H ${id}`, stat: 'mind', xp: 10, cadence: { type: 'daily' }, ...extra });
const task = (id: string) => ({ id, title: 'secret task', done: false, context: 'job', tags: [], effort: 1, stat: 'mind' });
const journal = (id: string) => ({ id, date: '2026-12-01', body: 'dear diary', kind: 'daily' });
const mood = (date: string, slot: string, m: number) => ({ id: `mood:${date}:${slot}`, date, slot, mood: m, word: 'ok' });
const err = async (p: Promise<unknown>) => { try { await p; return ''; } catch (e) { return String((e as Error).message); } };

describe('0010 couples', () => {
  let db: PGlite; let a: string; let b: string; let c: string;
  beforeAll(async () => {
    db = await createDb();
    [a, b, c] = [await createUser(db), await createUser(db), await createUser(db)];
    await asUser(db, a).push([item('meta', 'settings', { id: 'settings', theme: 'dark', wakeTime: '07:00', name: 'Dinesh', settledThrough: '2026-12-01' })]);
    await asUser(db, b).push([item('meta', 'settings', { id: 'settings', theme: 'light', wakeTime: '06:50', name: 'Keneisha', settledThrough: '2026-12-01' })]);
  }, 60_000);

  it('is idempotent (re-running every migration changes nothing and does not fail)', async () => {
    await applyMigrations(db);
    expect(await asUser(db, a).rpc('couple_status')).toMatchObject({ linked: false });
  });

  it('invite: 6-character code, one open per person, own code rejected, wrong codes counted', async () => {
    const inv = await asUser(db, a).rpc('create_invite');
    expect(inv.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const inv2 = await asUser(db, a).rpc('create_invite');
    expect(inv2.code).not.toBe(inv.code);
    expect((await asAdmin(db).query('select count(*)::int n from couple_invites where inviter = $1 and used_at is null', [a]))[0].n).toBe(1);
    expect(await err(asUser(db, a).rpc('accept_invite', { p_code: inv2.code }))).toMatch(/your own code/);
    expect((await asUser(db, b).rpc('accept_invite', { p_code: inv.code })).error).toMatch(/not valid/); // replaced
    expect((await asUser(db, a).rpc('couple_status')).invite.code).toBe(inv2.code);
  });

  it('accept links both, case and spaces are forgiven, the code is single-use', async () => {
    const { code } = await asUser(db, a).rpc('create_invite');
    const st = await asUser(db, b).rpc('accept_invite', { p_code: ` ${code.toLowerCase().slice(0, 3)}-${code.slice(3)} ` });
    expect(st).toMatchObject({ linked: true, partner_id: a, partner_name: 'Dinesh' });
    expect(await asUser(db, a).rpc('couple_status')).toMatchObject({ linked: true, partner_id: b, partner_name: 'Keneisha', invite: null });
    expect((await asUser(db, c).rpc('accept_invite', { p_code: code })).error).toMatch(/not valid/);
    expect(await err(asUser(db, a).rpc('create_invite'))).toMatch(/already linked/);
  });

  it('a linked person cannot be taken by a third person', async () => {
    const { code } = await asUser(db, c).rpc('create_invite');
    expect(await err(asUser(db, a).rpc('accept_invite', { p_code: code }))).toMatch(/already linked/);
    await asAdmin(db).query('delete from couple_invites where inviter = $1', [c]);
  });

  it('partner reads only the allowed collections, never tasks or journal, and never a stranger', async () => {
    const r = await asUser(db, a).push([
      item('habits', 'h1', habit('h1', { mustDo: true })), item('habitLogs', 'l1', { id: 'l1', habitId: 'h1', date: '2026-12-02', level: 'full' }),
      item('tasks', 't1', task('t1')), item('journal', 'j1', journal('j1')), item('moods', 'mood:2026-12-02:morning', mood('2026-12-02', 'morning', 4)),
    ]);
    expect(r.map((x: { status: string }) => x.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    const rows = await asUser(db, b).rpc('pull_partner', { p_after: 0, p_limit: 1000 });
    const cols = new Set(rows.map((x: { collection: string }) => x.collection));
    expect(cols.has('habits') && cols.has('habitLogs') && cols.has('moods') && cols.has('meta')).toBe(true);
    expect(cols.has('tasks')).toBe(false); expect(cols.has('journal')).toBe(false);
    expect(rows.find((x: { id: string }) => x.id === 'h1').data.mustDo).toBe(true);
    expect(rows.find((x: { id: string }) => x.id === 'mood:2026-12-02:morning').data).toMatchObject({ slot: 'morning', mood: 4 });
    // cursor
    const max = Math.max(...rows.map((x: { seq: number }) => Number(x.seq)));
    expect(await asUser(db, b).rpc('pull_partner', { p_after: max, p_limit: 1000 })).toEqual([]);
    // deletes travel as tombstones of allowed collections only
    await asUser(db, a).push([item('habitLogs', 'l1', {}, 1, true), item('tasks', 't1', {}, 1, true)]);
    const later = await asUser(db, b).rpc('pull_partner', { p_after: max, p_limit: 1000 });
    expect(later.map((x: { collection: string; deleted: boolean }) => `${x.collection}:${x.deleted}`)).toEqual(['habitLogs:true']);
    // a stranger gets nothing
    expect(await asUser(db, c).rpc('pull_partner', { p_after: 0, p_limit: 1000 })).toEqual([]);
  });

  it('no direct table access to any couple table, moods only own rows', async () => {
    for (const t of ['couples', 'couple_invites', 'couple_items', 'couple_invite_attempts']) {
      expect(await err(asUser(db, a).query(`select * from public.${t}`))).toMatch(/permission denied/);
      expect(await err(asUser(db, a).query(`insert into public.${t} default values`))).toMatch(/permission denied/);
    }
    expect(await asUser(db, b).query('select * from public.moods')).toEqual([]);
    expect((await asUser(db, a).query('select * from public.moods')).length).toBe(1);
    for (const f of ['_active_couple', '_readable_couple', '_display_name']) expect(await err(asUser(db, a).query(`select public.${f}($1)`, [a]))).toMatch(/permission denied/);
  });

  it('shared items: both write, versions conflict like push_records, both read, a stranger reads nothing', async () => {
    const A = asUser(db, a), B = asUser(db, b);
    const r1 = await A.rpc('push_couple', { p_items: [item('rewards', 'r1', { id: 'r1', title: 'Movie night', at: 7 })], p_device_id: 'dA' });
    expect(r1[0]).toMatchObject({ status: 'ok', row: { version: 1, author: a } });
    const r2 = await B.rpc('push_couple', { p_items: [item('rewards', 'r1', { id: 'r1', title: 'Movie night!', at: 7 }, 1)] });
    expect(r2[0]).toMatchObject({ status: 'ok', row: { version: 2, author: b } });
    const stale = await A.rpc('push_couple', { p_items: [item('rewards', 'r1', { id: 'r1', title: 'stale', at: 7 }, 1)] });
    expect(stale[0]).toMatchObject({ status: 'conflict', row: { version: 2, data: { title: 'Movie night!' } } });
    const bad = await A.rpc('push_couple', { p_items: [item('nope', 'x'), item('cheers', 'c1', { id: 'c1', text: 'x'.repeat(30000) })] });
    expect(bad.map((x: { status: string }) => x.status)).toEqual(['rejected', 'rejected']);
    const del = await B.rpc('push_couple', { p_items: [item('rewards', 'r1', {}, 2, true)] });
    expect(del[0]).toMatchObject({ status: 'ok', row: { deleted: true, version: 3 } });
    const pulled = await A.rpc('pull_couple', { p_after: 0, p_limit: 100 });
    expect(pulled).toHaveLength(1); expect(pulled[0]).toMatchObject({ id: 'r1', deleted: true, version: 3 });
    expect(await asUser(db, c).rpc('pull_couple', { p_after: 0, p_limit: 100 })).toEqual([]);
    expect(await err(asUser(db, c).rpc('push_couple', { p_items: [item('rewards', 'x', { id: 'x' })] }))).toMatch(/Not linked/);
  });

  it('unlink: partner data stops at once, shared items stay readable (read-only) for both, then they can link again', async () => {
    await asUser(db, a).rpc('push_couple', { p_items: [item('jar', 'd1', { id: 'd1', text: 'Picnic' })] });
    const st = await asUser(db, b).rpc('unlink_couple');
    expect(st).toMatchObject({ linked: false, archive: true });
    expect(await asUser(db, b).rpc('pull_partner', { p_after: 0, p_limit: 1000 })).toEqual([]);
    expect(await asUser(db, a).rpc('pull_partner', { p_after: 0, p_limit: 1000 })).toEqual([]);
    expect((await asUser(db, a).rpc('pull_couple', { p_after: 0, p_limit: 100 })).some((x: { id: string }) => x.id === 'd1')).toBe(true);
    expect(await err(asUser(db, a).rpc('push_couple', { p_items: [item('jar', 'd2', { id: 'd2' })] }))).toMatch(/Not linked/);
    const { code } = await asUser(db, b).rpc('create_invite');
    expect(await asUser(db, a).rpc('accept_invite', { p_code: code })).toMatchObject({ linked: true, partner_id: b });
    // a new couple starts with an empty shared space
    expect(await asUser(db, a).rpc('pull_couple', { p_after: 0, p_limit: 100 })).toEqual([]);
  });

  it('rate limit: the 11th wrong code within an hour is refused even when right', async () => {
    const d = await createUser(db); const e = await createUser(db);
    for (let i = 0; i < 10; i++) expect((await asUser(db, d).rpc('accept_invite', { p_code: 'ZZZZZZ' })).error).toMatch(/not valid/);
    const { code } = await asUser(db, e).rpc('create_invite');
    expect(await err(asUser(db, d).rpc('accept_invite', { p_code: code }))).toMatch(/Too many/);
  });

  it('moods and mustDo are included in backups', async () => {
    const snap = await asAdmin(db).query(`select public._snapshot_user($1, 'daily') j`, [a]);
    const rows = await asAdmin(db).query(`select payload from record_backups where user_id = $1 order by created_at desc limit 1`, [a]);
    expect(snap.length).toBe(1);
    const payload = rows[0].payload as { collection: string; data: { mustDo?: boolean } }[];
    expect(payload.some((x) => x.collection === 'moods')).toBe(true);
    expect(payload.find((x) => x.collection === 'habits')?.data.mustDo).toBe(true);
  });
});
