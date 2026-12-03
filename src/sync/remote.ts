import type { SupabaseClient } from '@supabase/supabase-js';
import type { BackupInfo, PushItem, PushResult, Remote, RemoteRow } from './types';

/* The Supabase implementation of Remote. RLS scopes every query to the signed-in user. */

export class RemoteAuthError extends Error {
  override name = 'AuthError';
  status = 401;
}
interface RpcError { message?: string; code?: string; status?: number; details?: string }

function fail(e: RpcError): never {
  const msg = e.message ?? 'Request failed';
  if (e.status === 401 || e.status === 403 || e.code === 'PGRST301' || /jwt|not authenticated|invalid token/i.test(msg)) throw new RemoteAuthError('Your session expired. Sign in again.');
  if (e.code === '42703' || e.code === '42883' || (e.code && /^PGRST20[245]$/.test(e.code)) || e.status === 404 || /push_records|records\.seq|list_backups|take_backup|restore_backup/.test(msg)) {
    throw new Error('The database upgrade has not been applied yet. Run supabase/apply-all.sql in the Supabase SQL editor. Your changes are kept on this device.');
  }
  const err = new Error(msg) as Error & { code?: string; status?: number };
  err.code = e.code; err.status = e.status;
  throw err;
}

const COLS = 'collection,id,data,deleted,version,seq,updated_at,device_id';
const toRow = (o: RemoteRow): RemoteRow => ({ collection: o.collection, id: o.id, data: o.data, deleted: o.deleted, version: Number(o.version), seq: Number(o.seq), updated_at: o.updated_at, device_id: o.device_id ?? null });

/** The RPC does not exist (database not migrated yet): PostgREST "function not found" (PGRST202), a 404, or Postgres undefined_function (42883). */
export const isMissingFunction = (e: RpcError): boolean => e.code === 'PGRST202' || e.code === '42883' || e.status === 404;

/* ---- realtime ----
   Before the typed-table migration (supabase/drafts/0008_typed_tables.sql) every change is a row of `records` carrying its own JSON: it is applied directly.
   After it, data lives in one table per collection plus `deleted_items`; their change events carry columns, not the app's JSON, so an event is only a
   NUDGE: the adapter fetches everything after the highest seq it has seen through pull_changes (the same rows a pull returns) and hands those on. */
export const LEGACY_TABLE = 'records';
/** Typed tables published to realtime (the item tables of 0008 and deleted_items). */
export const TYPED_TABLES = ['habits', 'habit_logs', 'tasks', 'routine_blocks', 'workouts', 'body_log', 'journal_entries', 'rewards', 'xp_events', 'books',
  'conversations', 'rejections', 'saved_videos', 'channels', 'courses', 'one_logs', 'wake_log', 'settings', 'preferences', 'deleted_items'];
/** Map a realtime change payload (`payload.new`) of the legacy `records` table to a RemoteRow, or undefined when it is not a usable row (DELETE events, other tables, missing fields). */
export function rowFromRealtime(table: string, rec: unknown): RemoteRow | undefined {
  const n = rec as Record<string, unknown> | null;
  if (table !== LEGACY_TABLE || !n || typeof n !== 'object' || typeof n.id !== 'string' || typeof n.collection !== 'string') return undefined;
  if (n.version === undefined || n.seq === undefined || n.data === undefined) return undefined;
  return toRow({ collection: n.collection, id: n.id, data: n.data as Record<string, unknown>, deleted: !!n.deleted, version: Number(n.version), seq: Number(n.seq), updated_at: String(n.updated_at ?? ''), device_id: (n.device_id as string | null | undefined) ?? null });
}

export type PullMode = 'rpc' | 'table';
export interface SupabaseRemote extends Remote { pullMode(): PullMode | undefined }

export function createSupabaseRemote(client: SupabaseClient, userIdHint?: string): SupabaseRemote {
  let mode: PullMode | undefined; // decided by the first pull: the RPC when the database has it, else the old table select
  let seen = 0;                   // highest seq handed out so far (pulls and nudges): realtime nudges fetch everything after it
  const note = (rows: RemoteRow[]): RemoteRow[] => { for (const r of rows) if (r.seq > seen) seen = r.seq; return rows; };
  const pullTable = async (since: number, limit: number): Promise<RemoteRow[]> => {
    const { data, error } = await client.from('records').select(COLS).gt('seq', since).order('seq', { ascending: true }).limit(limit);
    if (error) fail(error);
    return ((data ?? []) as RemoteRow[]).map(toRow);
  };
  const pull = async (sinceSeq: number, limit = 1000): Promise<RemoteRow[]> => {
    if (mode !== 'table') {
      const { data, error } = await client.rpc('pull_changes', { p_after: sinceSeq, p_limit: limit });
      if (!error) { mode = 'rpc'; return note(((data ?? []) as RemoteRow[]).map(toRow)); }
      if (!isMissingFunction(error)) fail(error);
      mode = 'table'; // not migrated yet: fall back (the next app start tries the RPC again)
    }
    return note(await pullTable(sinceSeq, limit));
  };
  /** Which tables to listen to. Decided by the first pull; until then a cheap probe (nothing is after seq 2^53). Undefined while offline. */
  const detectMode = async (): Promise<PullMode | undefined> => {
    if (mode) return mode;
    try { await pull(Number.MAX_SAFE_INTEGER, 1); } catch { /* offline / auth: try again later */ }
    return mode;
  };
  return {
    pullMode: () => mode,
    pull,
    async push(items: PushItem[], deviceId: string) {
      const { data, error } = await client.rpc('push_records', { p_items: items, p_device_id: deviceId });
      if (error) fail(error);
      return ((data ?? []) as PushResult[]).map((r) => ({ collection: r.collection, id: r.id, status: r.status, reason: r.reason, row: r.row ? toRow(r.row) : undefined }));
    },
    subscribe(onRow, onStatus) {
      let ch: ReturnType<SupabaseClient['channel']> | undefined; let closed = false;
      let timer: ReturnType<typeof setTimeout> | undefined; let busy = false; let again = false;
      // typed tables: fetch everything after the highest seq seen and hand it on like realtime rows (debounced, one fetch at a time)
      const catchUp = async () => {
        if (closed || seen === 0) return; // before the first pull there is nothing to catch up with: the engine's first pull covers it
        if (busy) { again = true; return; }
        busy = true;
        try {
          do {
            again = false;
            for (;;) {
              const { data, error } = await client.rpc('pull_changes', { p_after: seen, p_limit: 1000 });
              if (error || closed) break; // polling recovers
              const rows = note(((data ?? []) as RemoteRow[]).map(toRow));
              for (const r of rows) onRow(r);
              if (rows.length < 1000) break;
            }
          } while (again && !closed);
        } finally { busy = false; }
      };
      const nudge = () => { if (timer !== undefined) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void catchUp(); }, 250); };
      void (async () => {
        let uid = userIdHint;
        if (!uid) { try { uid = (await client.auth.getSession()).data.session?.user.id; } catch { /* ignore */ } }
        if (closed) return;
        if (!uid) { onStatus('down'); return; }
        let m = await detectMode();
        while (!m && !closed) { onStatus('down'); await new Promise((r) => setTimeout(r, 30_000)); m = await detectMode(); }
        if (closed || !m) return;
        const tables = m === 'rpc' ? TYPED_TABLES : [LEGACY_TABLE];
        let c = client.channel(`ledger-${uid}-${Math.random().toString(36).slice(2, 8)}`);
        for (const table of tables) {
          c = c.on('postgres_changes', { event: '*', schema: 'public', table, filter: `user_id=eq.${uid}` }, (payload) => {
            if (m === 'rpc') { nudge(); return; }
            const row = rowFromRealtime(table, payload.new); // DELETE events (tombstone purge) carry no data: ignored
            if (row) onRow(row);
          });
        }
        ch = c.subscribe((st) => onStatus(st === 'SUBSCRIBED' ? 'live' : 'down'));
      })();
      return () => { closed = true; if (timer !== undefined) clearTimeout(timer); if (ch) void client.removeChannel(ch); };
    },
    async listBackups() {
      const { data, error } = await client.rpc('list_backups', { p_include_safety: false });
      if (error) fail(error);
      return ((data ?? []) as BackupInfo[]).map((b) => ({ taken_on: b.taken_on, row_count: Number(b.row_count) }));
    },
    async takeBackup() {
      const { data, error } = await client.rpc('take_backup');
      if (error) fail(error);
      const b = data as BackupInfo;
      return { taken_on: b.taken_on, row_count: Number(b.row_count) };
    },
    async restoreBackup(takenOn) {
      const { data, error } = await client.rpc('restore_backup', { p_date: takenOn, p_kind: 'daily' });
      if (error) fail(error);
      return Number(data);
    },
  };
}
